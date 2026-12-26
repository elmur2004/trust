/** Site photos: what never reaches the gallery, the engineer's suggestion, sections, paging and zip parts. */
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { portalGallery, portalGalleryInfo } from "@/modules/portal/repo";
import { buildAcceptedVersion } from "@/test/fixtures/projects";
import { expectPortalSafe } from "@/test/portal-safety";
import { buildProject, buildUser } from "@/test/fixtures/users";
import {
  countPhotos,
  dayPhotos,
  projectPhotos,
  publishSections,
  publishToClient,
  suggestFromSite,
  zipEntries,
} from "../gallery";
import { uploadFile, uploadImage } from "../service";

const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return 200;
  } catch (e) {
    return toProblem(e).status;
  }
};

describe("site photos (real Postgres)", () => {
  let manager: Ctx, eng: Ctx, otherEng: Ctx, client: Ctx;
  let projectId: string;
  let sectionId: string;
  let lineId: string;
  const photos: string[] = [];
  const mutations: string[] = [];
  let clientPhoto: string;
  let shade = 10;
  const jpeg = () =>
    sharp({ create: { width: 64, height: 48, channels: 3, background: { r: (shade += 7) % 255, g: 90, b: 40 } } })
      .jpeg()
      .toBuffer();
  const shoot = async (over: { takenAt?: string; lat?: number; lng?: number } = {}) => {
    const clientMutationId = randomUUID();
    const r = await uploadImage(eng, {
      data: await jpeg(),
      mime: "image/jpeg",
      kind: "PHOTO",
      projectId,
      clientMutationId,
      ...over,
    });
    return { id: r.mediaId, clientMutationId };
  };

  beforeAll(async () => {
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    const accepted = await buildAcceptedVersion(db, manager);
    const engId = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
    const p = await buildProject(db, { members: [{ userId: engId, role: "SITE_ENGINEER" }] });
    projectId = p.project.id;
    await db.project.update({
      where: { id: projectId },
      data: { clientId: accepted.client.id, acceptedVersionId: accepted.versionId },
    });
    const line = await db.estimateLine.findFirstOrThrow({
      where: { versionId: accepted.versionId },
      select: { id: true, sectionId: true },
    });
    lineId = line.id;
    sectionId = line.sectionId;
    eng = { userId: engId, role: "SITE_ENGINEER", projectIds: [projectId] };
    otherEng = { userId: (await buildUser(db, { role: "SITE_ENGINEER" })).id, role: "SITE_ENGINEER", projectIds: [] };
    const cu = await buildUser(db, { role: "CLIENT" });
    await db.projectMember.create({ data: { projectId, userId: cu.id, role: "CLIENT" } });
    await db.client.update({ where: { id: accepted.client.id }, data: { portalUserId: cu.id } });
    client = { userId: cu.id, role: "CLIENT", clientId: accepted.client.id, projectIds: [projectId] };
    for (let k = 0; k < 5; k++) {
      const s = await shoot();
      photos.push(s.id);
      mutations.push(s.clientMutationId);
    }
    clientPhoto = (
      await uploadFile(client, {
        data: await jpeg(),
        mime: "image/jpeg",
        kind: "PHOTO",
        projectId,
        clientMutationId: randomUUID(),
      })
    ).mediaId;
  }, 120_000);

  it("keeps the shutter's time and place; a time in the future is not believed", async () => {
    const takenAt = new Date(Date.now() - 3 * 3600_000).toISOString();
    const a = await shoot({ takenAt, lat: 30.05, lng: 31.25 });
    const row = await db.mediaAsset.findUniqueOrThrow({ where: { id: a.id } });
    expect(row.takenAt?.toISOString()).toBe(takenAt);
    expect(Number(row.lat)).toBeCloseTo(30.05);
    expect(Number(row.lng)).toBeCloseTo(31.25);
    const b = await shoot({ takenAt: new Date(Date.now() + 86_400_000).toISOString() });
    const late = await db.mediaAsset.findUniqueOrThrow({ where: { id: b.id } });
    expect(late.takenAt!.getTime()).toBeLessThanOrEqual(Date.now());
    photos.push(a.id, b.id);
  });

  it("what a client uploads is never in the gallery, the zip, or publishable", async () => {
    const ids = (await projectPhotos(manager, projectId)).map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining(photos));
    expect(ids).not.toContain(clientPhoto);
    expect((await dayPhotos(eng, projectId)).map((p) => p.id)).not.toContain(clientPhoto);
    expect(await status(publishToClient(manager, { projectId, mediaIds: [clientPhoto] }))).toBe(422);
    expect(await status(suggestFromSite(eng, { mediaId: clientPhoto, suggested: true }))).toBe(404);
    expect(await status(zipEntries(manager, { projectId, mediaIds: [clientPhoto] }))).toBe(404);
    expect((await zipEntries(manager, { projectId })).entries).toHaveLength(photos.length);
  });

  it("the engineer suggests a photo (also by the upload's id), twice is once, and can take it back", async () => {
    const r = await suggestFromSite(eng, { photoMutationId: mutations[0]!, suggested: true });
    expect(r).toMatchObject({ mediaId: photos[0], visibility: "PENDING_CLIENT", replay: false });
    expect((await suggestFromSite(eng, { mediaId: photos[0]!, suggested: true })).replay).toBe(true);
    await suggestFromSite(eng, { mediaId: photos[1]!, suggested: true });
    await suggestFromSite(eng, { mediaId: photos[1]!, suggested: false });
    const pending = await projectPhotos(manager, projectId, { visibility: "PENDING_CLIENT" });
    expect(pending.map((p) => p.id)).toEqual([photos[0]]);
    const day = await dayPhotos(eng, projectId);
    expect(day.find((p) => p.id === photos[0])).toMatchObject({
      visibility: "PENDING_CLIENT",
      clientMutationId: mutations[0],
    });
    expect(await status(suggestFromSite(otherEng, { mediaId: photos[1]!, suggested: true }))).toBe(403);
    expect(await status(dayPhotos(otherEng, projectId))).toBe(403);
    expect(await status(suggestFromSite(eng, { photoMutationId: randomUUID(), suggested: true }))).toBe(404);
  });

  it("publishing can name the section; the client browses by section; published stays published", async () => {
    expect((await publishSections(manager, projectId)).map((s) => s.id)).toContain(sectionId);
    expect(await status(publishSections(eng, projectId))).toBe(403);
    expect(
      await status(publishToClient(manager, { projectId, mediaIds: [photos[1]!], estimateSectionId: "nope" })),
    ).toBe(422);
    await publishToClient(manager, { projectId, mediaIds: [photos[0]!, photos[1]!], estimateSectionId: sectionId });
    // a task's photo gets its section through the line; this one has neither
    const task = await db.task.create({
      data: {
        projectId,
        assigneeId: eng.userId,
        workDate: new Date(Date.UTC(2026, 0, 5)),
        title: "مباني",
        estimateLineId: lineId,
        createdById: manager.userId,
      },
    });
    await db.mediaAsset.update({ where: { id: photos[2] }, data: { taskId: task.id } });
    await publishToClient(manager, { projectId, mediaIds: [photos[2]!, photos[3]!] });
    // suggesting or taking back a published photo changes nothing
    expect((await suggestFromSite(eng, { mediaId: photos[0]!, suggested: true })).visibility).toBe("CLIENT_APPROVED");
    expect((await suggestFromSite(eng, { mediaId: photos[0]!, suggested: false })).visibility).toBe("CLIENT_APPROVED");

    const all = await portalGallery(client, projectId);
    expectPortalSafe(all);
    const bySection = Object.fromEntries(all.map((p) => [p.id, p.section]));
    expect(bySection).toEqual({
      [photos[0]!]: "مباني",
      [photos[1]!]: "مباني",
      [photos[2]!]: "مباني",
      [photos[3]!]: null,
    });
    const info = await portalGalleryInfo(client, projectId);
    expect(info.total).toBe(4);
    expect(info.sections).toEqual([
      { title: "مباني", count: 3 },
      { title: null, count: 1 },
    ]);
    expect((await portalGallery(client, projectId, 10, { section: "مباني" })).map((p) => p.id).sort()).toEqual(
      photos.slice(0, 3).sort(),
    );
    expect((await portalGallery(client, projectId, 10, { section: null })).map((p) => p.id)).toEqual([photos[3]]);
  });

  it("galleries are paged, not capped", async () => {
    expect(await countPhotos(manager, projectId)).toBe(photos.length);
    const first = await projectPhotos(manager, projectId, { take: 3 });
    expect(first).toHaveLength(3);
    const more = await projectPhotos(manager, projectId, { take: 100 });
    expect(more).toHaveLength(photos.length);
    expect(more.slice(0, 3).map((p) => p.id)).toEqual(first.map((p) => p.id));
    expect(await portalGallery(client, projectId, 2)).toHaveLength(2);
  });

  it("above the zip limit the download comes in numbered parts that together hold every photo", async () => {
    await db.setting.upsert({
      where: { key: "media.zipMaxFiles" },
      create: { key: "media.zipMaxFiles", value: 3 },
      update: { value: 3 },
    });
    expect(await status(zipEntries(manager, { projectId }))).toBe(422);
    const parts = await Promise.all([1, 2, 3].map((part) => zipEntries(manager, { projectId, part })));
    const names = parts.flatMap((p) => p.entries.map((e) => e.name));
    expect(names).toHaveLength(photos.length);
    expect(new Set(names).size).toBe(photos.length);
    expect(parts[1]!.name).toContain("part-2");
    expect(await status(zipEntries(manager, { projectId, part: 4 }))).toBe(404);
    expect((await zipEntries(client, { projectId, part: 2 })).entries).toHaveLength(1);
    await db.setting.delete({ where: { key: "media.zipMaxFiles" } });
  });
});
