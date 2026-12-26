/** Attachments for the staff app and the portal: who may add a file to what, and who may read it back. */
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { storage } from "@/lib/storage";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { readableMedia, uploadFile, type FileInput } from "../service";

const outcome = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    const x = toProblem(e);
    const d = x.body.details as { message?: string }[] | undefined;
    return `${x.status} ${Array.isArray(d) && d[0]?.message ? d[0].message : x.body.code}`;
  }
};

describe("uploadFile and readableMedia (real Postgres)", () => {
  let owner: Ctx, manager: Ctx, accountant: Ctx, eng: Ctx, otherEng: Ctx, designer: Ctx, client: Ctx, otherClient: Ctx;
  let projectId: string, clientId: string, visitId: string;
  let jpeg: Buffer;
  const pdf = Buffer.from("%PDF-1.7\nتجربة");
  const file = (over: Partial<FileInput>): FileInput => ({
    data: pdf,
    mime: "application/pdf",
    fileName: "عقد.pdf",
    kind: "DOCUMENT",
    clientMutationId: randomUUID(),
    ...over,
  });

  beforeAll(async () => {
    jpeg = await sharp({ create: { width: 90, height: 60, channels: 3, background: "#884422" } })
      .jpeg()
      .toBuffer();
    const u = async (role: Ctx["role"]): Promise<Ctx> => ({ userId: (await buildUser(db, { role })).id, role });
    [owner, manager, accountant, eng, otherEng, designer, client, otherClient] = await Promise.all([
      u("OWNER"),
      u("MANAGER"),
      u("ACCOUNTANT"),
      u("SITE_ENGINEER"),
      u("SITE_ENGINEER"),
      u("DESIGNER"),
      u("CLIENT"),
      u("CLIENT"),
    ]);
    const p = await buildProject(db, {
      members: [
        { userId: eng.userId, role: "SITE_ENGINEER" },
        { userId: client.userId, role: "CLIENT" },
      ],
    });
    projectId = p.project.id;
    clientId = p.client.id;
    await db.client.update({ where: { id: clientId }, data: { portalUserId: client.userId } });
    eng.projectIds = [projectId];
    otherEng.projectIds = [];
    Object.assign(client, { clientId, projectIds: [projectId] });
    Object.assign(otherClient, { clientId: "someone-else", projectIds: [] });
    visitId = (await db.siteVisit.create({ data: { clientId, scheduledAt: new Date(), engineerId: designer.userId } }))
      .id;
  });

  it("the bytes decide the type: a PDF is stored with its own name, a program is refused and leaves no file", async () => {
    const r = await uploadFile(manager, file({ clientId }));
    const m = await db.mediaAsset.findUniqueOrThrow({ where: { id: r.mediaId } });
    expect(m).toMatchObject({ kind: "DOCUMENT", mime: "application/pdf", fileName: "عقد.pdf", visibility: "INTERNAL" });
    expect((await storage.get(m.storageKey)).equals(pdf)).toBe(true);
    const before = await db.mediaAsset.count();
    expect(await outcome(uploadFile(manager, file({ clientId, data: Buffer.from("MZ\x90"), fileName: "a.pdf" })))).toBe(
      "422 FILE_TYPE",
    );
    expect(await outcome(uploadFile(manager, file({ clientId, kind: "PHOTO" })))).toBe("422 NOT_AN_IMAGE");
    expect(await db.mediaAsset.count()).toBe(before);
  });

  it("repeating an upload returns the same file; somebody else's number is refused", async () => {
    const i = file({ clientId });
    const a = await uploadFile(manager, i);
    const b = await uploadFile(manager, i);
    expect(b).toMatchObject({ mediaId: a.mediaId, replay: true });
    expect(await outcome(uploadFile(owner, i))).toBe("409 DUPLICATE_MUTATION");
  });

  it("who may add a file to what", async () => {
    const image = { data: jpeg, mime: "image/jpeg", fileName: "p.jpg" };
    // a client's card: owner and manager; the accountant adds only a payment's receipt
    expect(await outcome(uploadFile(accountant, file({ clientId })))).toMatch(/^403/);
    expect(await outcome(uploadFile(accountant, file({ clientId, kind: "RECEIPT" })))).toBe("OK");
    expect(await outcome(uploadFile(eng, file({ clientId })))).toMatch(/^403/);
    // a visit: the office, or the person it is assigned to
    expect(await outcome(uploadFile(designer, file({ siteVisitId: visitId, kind: "PHOTO", ...image })))).toBe("OK");
    expect(await outcome(uploadFile(eng, file({ siteVisitId: visitId, kind: "PHOTO", ...image })))).toMatch(/^403/);
    expect(await outcome(uploadFile(eng, file({ siteVisitId: "nope", kind: "PHOTO", ...image })))).toMatch(/^403/);
    // a site: its own people
    expect(await outcome(uploadFile(eng, file({ projectId })))).toBe("OK");
    expect(await outcome(uploadFile(otherEng, file({ projectId })))).toMatch(/^403/);
    // nothing yet: a receipt for finance only, and a photo always needs a subject
    expect(await outcome(uploadFile(accountant, file({ kind: "RECEIPT", ...image })))).toBe("OK");
    expect(await outcome(uploadFile(manager, file({ kind: "RECEIPT", ...image })))).toMatch(/^403/);
    expect(await outcome(uploadFile(accountant, file({ kind: "PHOTO", ...image })))).toBe("422 TARGET_REQUIRED");
    expect(await outcome(uploadFile(manager, file({ projectId, clientId })))).toBe("422 ONE_TARGET");
  });

  it("a client attaches to their own project only, and not while the portal is locked", async () => {
    expect(await outcome(uploadFile(client, file({ projectId })))).toBe("OK");
    expect(await outcome(uploadFile(otherClient, file({ projectId })))).toMatch(/^403/);
    expect(await outcome(uploadFile(client, file({ clientId })))).toMatch(/^403/);
    expect(await outcome(uploadFile(client, file({ projectId, kind: "RECEIPT" })))).toMatch(/^403/);
    const lock = await db.portalLock.create({
      data: { projectId, rule: "MANUAL", lockedById: accountant.userId, message: "سداد" },
    });
    expect(await outcome(uploadFile(client, file({ projectId })))).toMatch(/^423/);
    await db.portalLock.update({
      where: { id: lock.id },
      data: { releasedAt: new Date(), releasedById: accountant.userId, releaseReason: "اتسدد" },
    });
  });

  it("who may read a file back", async () => {
    const doc = (await uploadFile(manager, file({ projectId }))).mediaId;
    expect(await outcome(readableMedia(accountant, doc))).toBe("OK");
    // not attached anywhere yet: neither the site nor the client sees it
    expect(await outcome(readableMedia(eng, doc))).toMatch(/^403/);
    expect(await outcome(readableMedia(client, doc))).toMatch(/^403/);
    const attach = async (kind: "INTERNAL" | "CLIENT", mediaId: string) => {
      const c = await db.conversation.upsert({
        where: { projectId_kind: { projectId, kind } },
        create: { projectId, kind },
        update: {},
      });
      const m = await db.message.create({ data: { conversationId: c.id, authorId: manager.userId, body: "ملف" } });
      await db.mediaAsset.update({ where: { id: mediaId }, data: { messageId: m.id } });
      return m.id;
    };
    const inside = (await uploadFile(manager, file({ projectId }))).mediaId;
    await attach("INTERNAL", inside);
    expect(await outcome(readableMedia(eng, inside))).toBe("OK");
    expect(await outcome(readableMedia(otherEng, inside))).toMatch(/^403/);
    expect(await outcome(readableMedia(client, inside))).toMatch(/^403/); // the internal chat never reaches a client
    const shared = (await uploadFile(manager, file({ projectId }))).mediaId;
    const messageId = await attach("CLIENT", shared);
    expect(await outcome(readableMedia(client, shared))).toBe("OK");
    expect(await outcome(readableMedia(otherClient, shared))).toMatch(/^403/);
    await db.message.update({ where: { id: messageId }, data: { deletedAt: new Date() } });
    expect(await outcome(readableMedia(client, shared))).toMatch(/^403/);
    // a client's card and a visit
    const card = (await uploadFile(manager, file({ clientId }))).mediaId;
    expect(await outcome(readableMedia(client, card))).toMatch(/^403/);
    expect(await outcome(readableMedia(eng, card))).toMatch(/^403/);
    const visit = (await uploadFile(manager, file({ siteVisitId: visitId }))).mediaId;
    expect(await outcome(readableMedia(designer, visit))).toBe("OK");
    expect(await outcome(readableMedia(otherEng, visit))).toMatch(/^403/);
  });

  it("what is sent in a chat follows the chat: storekeepers only in their own site's internal chat", async () => {
    const sk = async (member: boolean): Promise<Ctx> => {
      const u = await buildUser(db, { role: "STOREKEEPER" });
      if (member) await db.projectMember.create({ data: { projectId, userId: u.id, role: "STOREKEEPER" } });
      return { userId: u.id, role: "STOREKEEPER" };
    };
    const [mine, stranger] = [await sk(true), await sk(false)];
    const send = async (kind: "INTERNAL" | "CLIENT", over: Partial<FileInput>) => {
      const mediaId = (await uploadFile(manager, file({ projectId, ...over }))).mediaId;
      const c = await db.conversation.upsert({
        where: { projectId_kind: { projectId, kind } },
        create: { projectId, kind },
        update: {},
      });
      const m = await db.message.create({ data: { conversationId: c.id, authorId: manager.userId, body: "ملف" } });
      await db.mediaAsset.update({ where: { id: mediaId }, data: { messageId: m.id } });
      return { mediaId, messageId: m.id };
    };
    const image = { data: jpeg, mime: "image/jpeg", fileName: "p.jpg", kind: "PHOTO" as const };
    for (const over of [{}, image]) {
      const inside = await send("INTERNAL", over);
      expect(await outcome(readableMedia(mine, inside.mediaId))).toBe("OK");
      expect(await outcome(readableMedia(stranger, inside.mediaId))).toMatch(/^40[34]/);
      const withClient = await send("CLIENT", over);
      expect(await outcome(readableMedia(mine, withClient.mediaId))).toMatch(/^40[34]/);
      expect(await outcome(readableMedia(eng, withClient.mediaId))).toBe("OK");
      // a deleted message takes its file with it, for the office it stays readable
      await db.message.update({ where: { id: inside.messageId }, data: { deletedAt: new Date() } });
      expect(await outcome(readableMedia(mine, inside.mediaId))).toMatch(/^40[34]/);
      expect(await outcome(readableMedia(manager, inside.mediaId))).toBe("OK");
    }
  });
});
