import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { storage } from "@/lib/storage";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { portalFeed, portalGallery, portalHome } from "@/modules/portal/repo";
import { expectPortalSafe } from "@/test/portal-safety";
import { clientCopyKey, hidePhoto, publishToClient, suggestForClient, unpublish, zipEntries } from "../gallery";
import { purgeOldSelfies } from "../retention";
import { readableMedia, storeImage, uploadImage } from "../service";

const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return { status: 200, code: "OK" };
  } catch (e) {
    const x = toProblem(e);
    return { status: x.status, code: x.body.code };
  }
};

const jpeg = (shade: number) =>
  sharp({ create: { width: 80, height: 60, channels: 3, background: { r: shade, g: 120, b: 60 } } })
    .jpeg()
    .toBuffer();

describe("gallery and client access (real Postgres)", () => {
  let manager: Ctx;
  let eng: Ctx;
  let client: Ctx;
  let otherClient: Ctx;
  let projectId: string;
  let project2: string;
  const photos: string[] = [];
  let foreign: string;

  const upload = async (ctx: Ctx, pid: string, shade: number) =>
    (
      await uploadImage(ctx, {
        data: await jpeg(shade),
        mime: "image/jpeg",
        kind: "PHOTO",
        projectId: pid,
        clientMutationId: randomUUID(),
      })
    ).mediaId;

  beforeAll(async () => {
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    const engId = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
    const p1 = await buildProject(db, { members: [{ userId: engId, role: "SITE_ENGINEER" }] });
    const p2 = await buildProject(db);
    projectId = p1.project.id;
    project2 = p2.project.id;
    eng = { userId: engId, role: "SITE_ENGINEER", projectIds: [projectId] };
    const cu = await buildUser(db, { role: "CLIENT" });
    await db.projectMember.create({ data: { projectId, userId: cu.id, role: "CLIENT" } });
    await db.client.update({ where: { id: p1.client.id }, data: { portalUserId: cu.id } });
    client = { userId: cu.id, role: "CLIENT", clientId: p1.client.id, projectIds: [projectId] };
    const cu2 = await buildUser(db, { role: "CLIENT" });
    await db.projectMember.create({ data: { projectId: project2, userId: cu2.id, role: "CLIENT" } });
    otherClient = { userId: cu2.id, role: "CLIENT", clientId: p2.client.id, projectIds: [project2] };
    for (let k = 0; k < 6; k++) photos.push(await upload(eng, projectId, 20 + k * 30));
    foreign = await upload(manager, project2, 200);
  });

  it("only owner/manager publish; a publication sets CLIENT_APPROVED with a chat card", async () => {
    expect((await status(publishToClient(eng, { projectId, mediaIds: [photos[0]] }))).status).toBe(403);
    expect((await status(publishToClient(manager, { projectId, mediaIds: [photos[0], foreign] }))).code).toBe(
      "VALIDATION",
    );
    const r = await publishToClient(manager, {
      projectId,
      mediaIds: photos.slice(0, 3),
      caption: "محارة الدور الأرضي",
    });
    expect(r.published).toBe(3);
    const pub = await db.mediaPublication.findUniqueOrThrow({
      where: { id: r.publicationId },
      include: { message: true },
    });
    expect(pub.message?.card).toMatchObject({ type: "photos_published", count: 3 });
    expect(
      await db.mediaAsset.count({ where: { publicationId: r.publicationId, visibility: "CLIENT_APPROVED" } }),
    ).toBe(3);
    expect((await status(publishToClient(manager, { projectId, mediaIds: photos.slice(0, 3) }))).code).toBe(
      "ALREADY_PUBLISHED",
    );
  });

  it("a client can never fetch an asset that is not CLIENT_APPROVED for their project (id guessing)", async () => {
    // engineer suggests one (PENDING_CLIENT), the manager hides another (HIDDEN)
    await suggestForClient(eng, { mediaId: photos[3] });
    await hidePhoto(manager, { mediaId: photos[4] });
    const selfie = await storeImage(await jpeg(90), "image/jpeg");
    const selfieRow = await db.mediaAsset.create({
      data: {
        kind: "SELFIE",
        storageKey: selfie.storageKey,
        thumbKey: selfie.thumbKey,
        mime: "image/webp",
        sizeBytes: selfie.sizeBytes,
        uploadedById: eng.userId,
        projectId,
      },
    });
    for (const id of [photos[3]!, photos[4]!, photos[5]!, foreign, selfieRow.id, randomUUID()]) {
      const r = await status(readableMedia(client, id));
      expect([403, 404]).toContain(r.status);
    }
    expect((await readableMedia(client, photos[0]!)).id).toBe(photos[0]);
    // the other client cannot see this project's approved photo either
    expect([403, 404]).toContain((await status(readableMedia(otherClient, photos[0]!))).status);
    // the portal lists exactly the approved ones
    expect((await portalGallery(client, projectId)).map((p) => p.id).sort()).toEqual(photos.slice(0, 3).sort());
    expect((await status(portalGallery(otherClient, projectId))).status).toBe(403);
  });

  it("portal home: newest approved photos only, changes that wait for this client only, nothing internal", async () => {
    // a change order starts as a draft (DB rule); sending it is the second write
    const draft = (projectId: string) =>
      db.changeOrder.create({
        data: {
          number: `CO-${randomUUID().slice(0, 8)}`,
          projectId,
          title: "زيادة",
          supervisionPct: "15",
          createdById: manager.userId,
        },
      });
    const [, sent, other] = [await draft(projectId), await draft(projectId), await draft(project2)];
    await db.changeOrder.updateMany({
      where: { id: { in: [sent.id, other.id] } },
      data: { status: "PENDING_CLIENT", submittedAt: new Date() },
    });
    const home = await portalHome(client, projectId);
    expect(home.photos.map((p) => p.id).sort()).toEqual(photos.slice(0, 3).sort());
    expect(home.waitingChangeOrders).toBe(1);
    expectPortalSafe(home, { allow: ["note"] }); // the note the reviewer wrote for the client
    expect((await status(portalHome(otherClient, projectId))).status).toBe(403);
    expect(await portalGallery(client, projectId, 2)).toHaveLength(2);
  });

  it("clients get a watermarked copy (cached once), staff get the stored file", async () => {
    const m = await db.mediaAsset.findUniqueOrThrow({ where: { id: photos[0] } });
    const key = await clientCopyKey(m);
    expect(key).toMatch(/\.wm\.webp$/);
    const [orig, wm] = await Promise.all([storage.get(m.storageKey), storage.get(key)]);
    expect(wm.equals(orig)).toBe(false);
    expect((await sharp(wm).metadata()).exif).toBeUndefined();
    const again = await db.mediaAsset.findUniqueOrThrow({ where: { id: photos[0] } });
    expect(again.watermarkKey).toBe(key);
    expect(await clientCopyKey(again)).toBe(key);
    // the watermark key is set once (DB)
    await expect(db.mediaAsset.update({ where: { id: photos[0] }, data: { watermarkKey: "x.webp" } })).rejects.toThrow(
      /immutable/,
    );
  });

  it("zip: staff pick site photos; a client only gets approved ones; other sites are refused", async () => {
    const staff = await zipEntries(manager, { projectId, mediaIds: [photos[0]!, photos[5]!] });
    expect(staff.entries).toHaveLength(2);
    const mine = await zipEntries(client, { projectId });
    expect(mine.entries).toHaveLength(3);
    expect((await status(zipEntries(client, { projectId, mediaIds: [photos[5]!] }))).status).toBe(404);
    expect((await status(zipEntries(otherClient, { projectId }))).status).toBe(403);
    expect((await status(zipEntries(eng, { projectId }))).status).toBe(403);
    const first = await mine.entries[0]!.load();
    expect(first.byteLength).toBeGreaterThan(0);
  });

  it("a locked portal answers 423 for media, gallery, feed and zip; unpublish removes a photo from the client", async () => {
    const lock = await db.portalLock.create({ data: { projectId, rule: "MANUAL", lockedById: manager.userId } });
    expect((await status(readableMedia(client, photos[0]!))).status).toBe(423);
    expect((await status(portalGallery(client, projectId))).status).toBe(423);
    expect((await status(portalFeed(client, projectId))).status).toBe(423);
    expect((await status(zipEntries(client, { projectId }))).status).toBe(423);
    // photos published meanwhile wait in the gallery and the chat: a locked client gets no notice (nor a push)
    const told = () => db.notification.count({ where: { userId: client.userId, type: "media.published" } });
    const before = await told();
    const late = await upload(eng, projectId, 240);
    await publishToClient(manager, { projectId, mediaIds: [late], caption: "والبوابة مقفولة" });
    expect(await told()).toBe(before);
    await unpublish(manager, { mediaId: late });
    await db.portalLock.update({
      where: { id: lock.id },
      data: { releasedAt: new Date(), releasedById: manager.userId, releaseReason: "اختبار" }, // phase 7: a reason
    });
    expect((await readableMedia(client, photos[0]!)).id).toBe(photos[0]);
    await unpublish(manager, { mediaId: photos[0] });
    expect([403, 404]).toContain((await status(readableMedia(client, photos[0]!))).status);
  });

  it("DB: only site photos with a publication can be client-approved; media is never deleted", async () => {
    await expect(
      db.mediaAsset.update({
        where: { id: photos[5] },
        data: { visibility: "CLIENT_APPROVED", approvedById: manager.userId, approvedAt: new Date() },
      }),
    ).rejects.toThrow();
    const pub = await db.mediaPublication.create({ data: { projectId: project2, createdById: manager.userId } });
    await expect(
      db.mediaAsset.update({
        where: { id: photos[5] },
        data: {
          visibility: "CLIENT_APPROVED",
          approvedById: manager.userId,
          approvedAt: new Date(),
          publicationId: pub.id,
        },
      }),
    ).rejects.toThrow(/immutable/);
    await expect(db.mediaAsset.delete({ where: { id: photos[5] } })).rejects.toThrow(/immutable/);
    await expect(db.mediaAsset.update({ where: { id: photos[5] }, data: { projectId: project2 } })).rejects.toThrow(
      /immutable/,
    );
  });

  it("field roles never read receipts or hidden photos; the client feed shows only client wording", async () => {
    const sk: Ctx = { userId: (await buildUser(db, { role: "STOREKEEPER" })).id, role: "STOREKEEPER" };
    const receipt = (
      await uploadImage(manager, {
        data: await jpeg(77),
        mime: "image/jpeg",
        kind: "RECEIPT",
        projectId,
        clientMutationId: randomUUID(),
      })
    ).mediaId;
    expect([403, 404]).toContain((await status(readableMedia(sk, receipt))).status);
    expect([403, 404]).toContain((await status(readableMedia(eng, receipt))).status);
    expect([403, 404]).toContain((await status(readableMedia(sk, photos[4]!))).status); // hidden earlier (not the uploader)
    expect((await readableMedia(manager, receipt)).id).toBe(receipt);
    // an accepted report with one labelled and one internal task
    const engId = eng.userId;
    const d = new Date(Date.UTC(2026, 0, 15));
    const s = await db.attendanceSession.create({
      data: {
        userId: engId,
        projectId,
        workDate: d,
        checkInAt: new Date("2026-01-15T06:00:00Z"),
        checkInLat: "30.1",
        checkInLng: "31.6",
        checkInAccuracy: 8,
        checkInDistance: 0,
      },
    });
    await db.attendanceSession.update({
      where: { id: s.id },
      data: { checkOutAt: new Date("2026-01-15T14:00:00Z"), autoClosed: true },
    });
    const r = await db.dailyReport.create({
      data: { projectId, authorId: engId, workDate: d, status: "SUBMITTED", submittedAt: new Date() },
    });
    for (const [title, clientLabel] of [
      ["مقاول اليومية بـ ٤٠٠", null],
      ["محارة الصالة", "محارة الصالة"],
    ] as const)
      await db.task.create({
        data: {
          projectId,
          assigneeId: engId,
          workDate: d,
          title,
          clientLabel,
          status: "DONE",
          completedAt: new Date(),
          requiresPhoto: false,
          createdById: manager.userId,
          dailyReportId: r.id,
        },
      });
    await db.dailyReport.update({
      where: { id: r.id },
      data: { status: "ACCEPTED", reviewedById: manager.userId, reviewedAt: new Date() },
    });
    const feed = await portalFeed(client, projectId);
    const items = feed.flatMap((x) => x.items);
    expect(items).toContain("محارة الصالة");
    expect(items.join(" ")).not.toContain("مقاول");
  });

  it("DB: evidence links are fixed once set", async () => {
    const m = await db.mediaAsset.findFirstOrThrow({ where: { id: photos[5] } });
    const s = await db.attendanceSession.create({
      data: {
        userId: eng.userId,
        projectId,
        workDate: new Date(Date.UTC(2026, 0, 20)),
        checkInAt: new Date("2026-01-20T06:00:00Z"),
        checkInLat: "30.1",
        checkInLng: "31.6",
        checkInAccuracy: 8,
        checkInDistance: 0,
      },
    });
    await db.mediaAsset.update({ where: { id: m.id }, data: { attendanceSessionId: s.id } });
    await db.attendanceSession.update({
      where: { id: s.id },
      data: { checkOutAt: new Date("2026-01-20T14:00:00Z"), autoClosed: true },
    });
    const s2 = await db.attendanceSession.create({
      data: {
        userId: eng.userId,
        projectId,
        workDate: new Date(Date.UTC(2026, 0, 21)),
        checkInAt: new Date("2026-01-21T06:00:00Z"),
        checkInLat: "30.1",
        checkInLng: "31.6",
        checkInAccuracy: 8,
        checkInDistance: 0,
      },
    });
    await expect(db.mediaAsset.update({ where: { id: m.id }, data: { attendanceSessionId: s2.id } })).rejects.toThrow(
      /immutable/,
    );
    await db.attendanceSession.update({
      where: { id: s2.id },
      data: { checkOutAt: new Date("2026-01-21T14:00:00Z"), autoClosed: true },
    });
  });

  it("selfie retention deletes the file after 12 months and keeps the row", async () => {
    const img = await storeImage(await jpeg(10), "image/jpeg");
    const old = await db.mediaAsset.create({
      data: {
        kind: "SELFIE",
        storageKey: img.storageKey,
        thumbKey: img.thumbKey,
        mime: "image/webp",
        sizeBytes: img.sizeBytes,
        uploadedById: eng.userId,
        projectId,
        createdAt: new Date(Date.now() - 400 * 86_400_000),
      },
    });
    const r = await purgeOldSelfies();
    expect(r.purged).toBeGreaterThanOrEqual(1);
    const row = await db.mediaAsset.findUniqueOrThrow({ where: { id: old.id } });
    expect(row.purgedAt).not.toBeNull();
    await expect(storage.get(img.storageKey)).rejects.toThrow();
    // a purged photo cannot be "un-purged", and only selfies can be purged
    await expect(db.mediaAsset.update({ where: { id: old.id }, data: { purgedAt: null } })).rejects.toThrow(
      /immutable/,
    );
    await expect(db.mediaAsset.update({ where: { id: photos[5] }, data: { purgedAt: new Date() } })).rejects.toThrow();
  });
});
