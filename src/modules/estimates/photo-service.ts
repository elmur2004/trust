/**
 * Pictures printed in the client's document: one on the cover, in place of the drawn plan, and a few under a section.
 * Only the link belongs to the estimate and is frozen with it; the media file is never deleted, so a version that was
 * sent keeps the pictures it was sent with.
 */
import "server-only";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, NotFound, Validation } from "@/lib/errors";
import { discardStored, storeImage } from "@/modules/media/service";
import { MAX_SECTION_PHOTOS } from "./schema";
import { draftVersion, log } from "./service";

const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "P2002";

/** What is printed changed: other open pages of this estimate must see that they are behind. */
const changed = (tx: Tx, versionId: string) =>
  tx.estimateVersion.update({ where: { id: versionId }, data: { editRevision: { increment: 1 } } });

/** The picture an upload made the first time it was sent. */
async function alreadyAdded(ctx: Ctx, clientMutationId: string) {
  const asset = await db.mediaAsset.findUnique({
    where: { clientMutationId },
    select: { uploadedById: true, estimatePhotos: { select: { id: true, versionId: true }, take: 1 } },
  });
  if (!asset) return null;
  const photo = asset.estimatePhotos[0];
  if (asset.uploadedById !== ctx.userId || !photo)
    throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم قبل كده");
  return { photoId: photo.id, versionId: photo.versionId };
}

/** Adds one picture to a draft; `sectionId` null = the cover, which has one: a new one takes its place. */
export async function addPhoto(
  ctx: Ctx,
  input: { versionId: string; sectionId: string | null; clientMutationId: string; data: Buffer; mime: string },
) {
  assertCan(ctx, "estimate.edit");
  const { versionId, sectionId, clientMutationId } = input;
  const again = await alreadyAdded(ctx, clientMutationId);
  if (again) return again;
  const img = await storeImage(input.data, input.mime, "media");
  try {
    return await db.$transaction(async (tx) => {
      await draftVersion(tx, versionId);
      let sortOrder = 0;
      if (sectionId) {
        if (!(await tx.estimateSection.findFirst({ where: { id: sectionId, versionId }, select: { id: true } })))
          throw NotFound("القسم");
        const there = await tx.estimatePhoto.findMany({ where: { versionId, sectionId }, select: { sortOrder: true } });
        if (there.length >= MAX_SECTION_PHOTOS)
          throw Validation(`القسم الواحد بياخد ${MAX_SECTION_PHOTOS} صور بالكتير`, [{ message: "TOO_MANY_PHOTOS" }]);
        sortOrder = Math.max(-1, ...there.map((p) => p.sortOrder)) + 1;
      } else await tx.estimatePhoto.deleteMany({ where: { versionId, sectionId: null } });
      const asset = await tx.mediaAsset.create({
        data: {
          ...img,
          kind: "PHOTO",
          mime: "image/webp",
          visibility: "INTERNAL",
          fromLibrary: true,
          takenAt: new Date(),
          uploadedById: ctx.userId,
          clientMutationId,
        },
        select: { id: true },
      });
      const photo = await tx.estimatePhoto.create({ data: { versionId, sectionId, assetId: asset.id, sortOrder } });
      await changed(tx, versionId);
      await log(tx, ctx, "estimate.edit", "EstimateVersion", versionId, undefined, {
        photoAdded: photo.id,
        assetId: asset.id,
        sectionId,
      });
      return { photoId: photo.id, versionId };
    });
  } catch (e) {
    await discardStored([img]);
    const first = isUniqueViolation(e) ? await alreadyAdded(ctx, clientMutationId) : null;
    if (first) return first;
    throw e;
  }
}

export async function removePhoto(ctx: Ctx, input: { photoId: string }) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const photo = await tx.estimatePhoto.findUnique({ where: { id: input.photoId } });
    if (!photo) throw NotFound("الصورة");
    await draftVersion(tx, photo.versionId);
    // taken off by someone else while this waited: gone is what was asked for
    const { count } = await tx.estimatePhoto.deleteMany({ where: { id: photo.id } });
    if (count) {
      await changed(tx, photo.versionId);
      await log(tx, ctx, "estimate.edit", "EstimateVersion", photo.versionId, {
        photoRemoved: photo.id,
        assetId: photo.assetId,
        sectionId: photo.sectionId,
        caption: photo.captionAr,
      });
    }
    return { versionId: photo.versionId };
  });
}

/** What is printed under the pictures; an empty caption prints none. */
export async function setPhotoCaptions(
  ctx: Ctx,
  input: { versionId: string; captions: { photoId: string; caption: string | null }[] },
) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const { id: versionId } = await draftVersion(tx, input.versionId);
    const before = new Map(
      (await tx.estimatePhoto.findMany({ where: { versionId } })).map((p) => [p.id, p.captionAr] as const),
    );
    if (input.captions.some((c) => !before.has(c.photoId))) throw NotFound("الصورة");
    const edits = input.captions
      .map((c) => ({ id: c.photoId, captionAr: c.caption?.trim() || null }))
      .filter((c) => c.captionAr !== before.get(c.id));
    if (!edits.length) return { versionId };
    for (const { id, captionAr } of edits) await tx.estimatePhoto.update({ where: { id }, data: { captionAr } });
    await changed(tx, versionId);
    await log(
      tx,
      ctx,
      "estimate.edit",
      "EstimateVersion",
      versionId,
      { photoCaptions: edits.map((c) => [c.id, before.get(c.id)]) },
      { photoCaptions: edits.map((c) => [c.id, c.captionAr]) },
    );
    return { versionId };
  });
}
