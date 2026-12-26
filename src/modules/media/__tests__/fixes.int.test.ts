/** Second-review fixes: the proof files of a stock movement, and the photo of a deleted chat message. */
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { deleteMessage, sendMessage } from "@/modules/chat/service";
import { postMovement } from "@/modules/inventory/service";
import { portalGallery } from "@/modules/portal/repo";
import { buildBrickCatalog } from "@/test/fixtures/catalog";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { countPhotos, dayPhotos, projectPhotos, publishToClient, unpublish, zipEntries } from "../gallery";
import { readableMedia, uploadImage } from "../service";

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

describe("media: second review (real Postgres)", () => {
  let manager: Ctx, eng: Ctx, otherEng: Ctx, keeper: Ctx, designer: Ctx, client: Ctx;
  let projectId: string;
  let jpeg: Buffer;

  const upload = async (ctx: Ctx, kind: "PHOTO" | "SIGNATURE") =>
    (
      await uploadImage(ctx, {
        data: jpeg,
        mime: "image/jpeg",
        kind,
        projectId,
        clientMutationId: randomUUID(),
      })
    ).mediaId;

  beforeAll(async () => {
    jpeg = await sharp({ create: { width: 90, height: 60, channels: 3, background: "#884422" } })
      .jpeg()
      .toBuffer();
    const u = async (role: Ctx["role"]): Promise<Ctx> => ({ userId: (await buildUser(db, { role })).id, role });
    [manager, eng, otherEng, keeper, designer, client] = await Promise.all([
      u("MANAGER"),
      u("SITE_ENGINEER"),
      u("SITE_ENGINEER"),
      u("STOREKEEPER"),
      u("DESIGNER"),
      u("CLIENT"),
    ]);
    const p = await buildProject(db, {
      members: [
        { userId: eng.userId, role: "SITE_ENGINEER" },
        { userId: client.userId, role: "CLIENT" },
      ],
    });
    projectId = p.project.id;
    await db.client.update({ where: { id: p.client.id }, data: { portalUserId: client.userId } });
    eng.projectIds = [projectId];
    otherEng.projectIds = [];
    Object.assign(client, { clientId: p.client.id, projectIds: [projectId] });
  });

  it("whoever may see the store opens the photo and signature of its movements; others never", async () => {
    const cat = await buildBrickCatalog(db);
    const supplierId = (await db.supplier.create({ data: { name: `مورد ${randomUUID().slice(0, 5)}` } })).id;
    const photo = await upload(eng, "PHOTO");
    const signature = await upload(eng, "SIGNATURE");
    const loose = await upload(eng, "SIGNATURE");
    await postMovement(eng, {
      projectId,
      type: "RECEIPT",
      materialId: cat.materials.water.id,
      qty: "2",
      unitId: cat.units.m3!,
      supplierId,
      varianceReason: "دفعة واحدة",
      photoAssetId: photo,
      signatureAssetId: signature,
    });
    const colleague: Ctx = {
      userId: (await buildUser(db, { role: "SITE_ENGINEER" })).id,
      role: "SITE_ENGINEER",
      projectIds: [projectId],
    };
    for (const id of [photo, signature]) {
      for (const ctx of [keeper, colleague, eng, manager]) expect((await readableMedia(ctx, id)).id).toBe(id);
      for (const ctx of [otherEng, designer, client]) expect(await outcome(readableMedia(ctx, id))).not.toBe("OK");
    }
    // a signature that belongs to no movement stays with its owner and the office
    expect(await outcome(readableMedia(keeper, loose))).not.toBe("OK");
    expect(await outcome(readableMedia(colleague, loose))).not.toBe("OK");
  });

  describe("the photo of a deleted chat message", () => {
    const inChat = async () => {
      const mediaId = await upload(eng, "PHOTO");
      const conv = await db.conversation.upsert({
        where: { projectId_kind: { projectId, kind: "INTERNAL" } },
        update: {},
        create: { projectId, kind: "INTERNAL" },
      });
      const { messageId } = await sendMessage(eng, {
        conversationId: conv.id,
        body: "صورة غلط",
        attachmentIds: [mediaId],
        clientMutationId: randomUUID(),
      });
      return { mediaId, messageId };
    };
    const gallery = async () => (await projectPhotos(manager, projectId, { take: 200 })).map((m) => m.id);

    it("leaves the gallery, the day's photos, the ZIP and the counts, and cannot be published", async () => {
      const m = await inChat();
      const before = await countPhotos(manager, projectId);
      expect(await gallery()).toContain(m.mediaId);
      await deleteMessage(manager, { messageId: m.messageId, reason: "صورة مش مناسبة" });
      expect(await gallery()).not.toContain(m.mediaId);
      expect(await countPhotos(manager, projectId)).toBe(before - 1);
      expect((await dayPhotos(eng, projectId)).map((x) => x.id)).not.toContain(m.mediaId);
      expect(await outcome(zipEntries(manager, { projectId, mediaIds: [m.mediaId] }))).toBe("404 NOT_FOUND");
      expect(await outcome(publishToClient(manager, { projectId, mediaIds: [m.mediaId] }))).toBe(
        "422 NOT_A_SITE_PHOTO",
      );
      // the office still opens the file for the record
      expect((await readableMedia(manager, m.mediaId)).id).toBe(m.mediaId);
    });

    it("one the office already published stays with the client, and the office can still take it back", async () => {
      const m = await inChat();
      await publishToClient(manager, { projectId, mediaIds: [m.mediaId] });
      await deleteMessage(manager, { messageId: m.messageId, reason: "صورة مش مناسبة" });
      expect((await portalGallery(client, projectId, 100)).map((x) => x.id)).toContain(m.mediaId);
      expect(await gallery()).toContain(m.mediaId);
      await unpublish(manager, { mediaId: m.mediaId });
      expect(await gallery()).not.toContain(m.mediaId);
    });
  });
});
