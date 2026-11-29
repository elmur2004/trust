/**
 * Media uploads and access (phase 5 minimum; gallery, client approval, watermark and zip arrive in phase 6).
 * Files live in the StorageDriver under media/{yyyy}/{mm}/{id}.webp — never under /public.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import type { MediaKind } from "@/generated/prisma/client";
import { assertCan, can, isScoped, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { Conflict, Forbidden, NotFound, Validation } from "@/lib/errors";
import { storage } from "@/lib/storage";
import { assertPortalOpen } from "@/modules/portal/lock";
import { ACCEPTED_IMAGE_MIME, MAX_UPLOAD_BYTES, processImage } from "./process";

const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "P2002";

export interface UploadInput {
  data: Buffer;
  mime: string;
  kind: Extract<MediaKind, "PHOTO" | "SELFIE" | "RECEIPT" | "SIGNATURE">;
  projectId: string;
  clientMutationId?: string | null;
  takenAt?: string | null;
  lat?: number | null;
  lng?: number | null;
}

async function replay(ctx: Ctx, clientMutationId: string | null | undefined) {
  if (!clientMutationId) return null;
  const m = await db.mediaAsset.findUnique({ where: { clientMutationId }, select: { id: true, uploadedById: true } });
  if (!m) return null;
  if (m.uploadedById !== ctx.userId) throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم قبل كده");
  return { mediaId: m.id, replay: true };
}

/** Stores one image (normalised to WebP + thumbnail + dHash). Idempotent by clientMutationId. */
export async function uploadImage(ctx: Ctx, i: UploadInput) {
  assertCan(ctx, "media.upload", { projectId: i.projectId });
  const again = await replay(ctx, i.clientMutationId);
  if (again) return again;
  if (i.data.byteLength === 0 || i.data.byteLength > MAX_UPLOAD_BYTES)
    throw Validation("حجم الصورة مش مسموح", [{ message: "FILE_TOO_LARGE" }]);
  if (!(ACCEPTED_IMAGE_MIME as readonly string[]).includes(i.mime))
    throw Validation("نوع الملف مش صورة", [{ message: "NOT_AN_IMAGE" }]);
  let img;
  try {
    img = await processImage(i.data);
  } catch {
    throw Validation("الملف مش صورة سليمة", [{ message: "NOT_AN_IMAGE" }]);
  }
  const now = new Date();
  const id = randomUUID().replaceAll("-", "");
  const dir = `media/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const key = `${dir}/${id}.webp`;
  const thumbKey = `${dir}/${id}.thumb.webp`;
  await storage.put(key, img.original);
  await storage.put(thumbKey, img.thumb);
  try {
    const m = await db.mediaAsset.create({
      data: {
        kind: i.kind,
        storageKey: key,
        thumbKey,
        mime: "image/webp",
        sizeBytes: img.original.byteLength,
        width: img.width,
        height: img.height,
        pHash: img.pHash,
        takenAt: i.takenAt ? new Date(i.takenAt) : now,
        lat: i.lat ?? null,
        lng: i.lng ?? null,
        visibility: "INTERNAL",
        uploadedById: ctx.userId,
        clientMutationId: i.clientMutationId ?? null,
        projectId: i.projectId,
      },
      select: { id: true },
    });
    return { mediaId: m.id, replay: false };
  } catch (e) {
    await Promise.allSettled([storage.remove(key), storage.remove(thumbKey)]);
    if (isUniqueViolation(e) && i.clientMutationId) {
      const r = await replay(ctx, i.clientMutationId);
      if (r) return r;
    }
    throw e;
  }
}

/** A stored image waiting for its MediaAsset row (written inside the caller's transaction). */
export interface StoredImage {
  storageKey: string;
  thumbKey: string;
  sizeBytes: number;
  width: number;
  height: number;
  pHash: string;
}

/**
 * Validates, normalises and stores an image without a DB row (attendance writes the row inside its transaction).
 * On a failed transaction the caller removes the files with `discardStored`.
 */
export async function storeImage(data: Buffer, mime: string, prefix = "attendance"): Promise<StoredImage> {
  if (data.byteLength === 0 || data.byteLength > MAX_UPLOAD_BYTES)
    throw Validation("حجم الصورة مش مسموح", [{ message: "FILE_TOO_LARGE" }]);
  if (!(ACCEPTED_IMAGE_MIME as readonly string[]).includes(mime))
    throw Validation("نوع الملف مش صورة", [{ message: "NOT_AN_IMAGE" }]);
  let img;
  try {
    img = await processImage(data);
  } catch {
    throw Validation("الملف مش صورة سليمة", [{ message: "NOT_AN_IMAGE" }]);
  }
  const now = new Date();
  const id = randomUUID().replaceAll("-", "");
  const dir = `${prefix}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const storageKey = `${dir}/${id}.webp`;
  const thumbKey = `${dir}/${id}.thumb.webp`;
  await storage.put(storageKey, img.original);
  await storage.put(thumbKey, img.thumb);
  return {
    storageKey,
    thumbKey,
    sizeBytes: img.original.byteLength,
    width: img.width,
    height: img.height,
    pHash: img.pHash,
  };
}

export const discardStored = (imgs: (StoredImage | null | undefined)[]) =>
  Promise.allSettled(imgs.flatMap((i) => (i ? [storage.remove(i.storageKey), storage.remove(i.thumbKey)] : [])));

/**
 * Who may read a file: the uploader; office roles (O, M, A); scoped site roles only non-selfie photos of their own
 * projects; clients only CLIENT_APPROVED assets of their own projects (portal lock is checked by the route).
 */
export async function readableMedia(ctx: Ctx, mediaId: string) {
  const m = await db.mediaAsset.findUnique({
    where: { id: mediaId },
    select: {
      id: true,
      kind: true,
      storageKey: true,
      thumbKey: true,
      mime: true,
      visibility: true,
      uploadedById: true,
      projectId: true,
      watermarkKey: true,
      takenAt: true,
      purgedAt: true,
      project: { select: { clientId: true } },
      message: { select: { deletedAt: true, conversation: { select: { kind: true, projectId: true } } } },
    },
  });
  const deny = () => (isScoped(ctx.role) ? Forbidden() : NotFound("الملف"));
  if (!m) throw deny();
  if (ctx.role === "CLIENT") {
    // approved gallery photos, or a photo staff attached in the project's client chat (phase 7 Q17)
    const inClientChat =
      !!m.message &&
      m.visibility !== "HIDDEN" &&
      !m.message.deletedAt &&
      m.message.conversation.kind === "CLIENT" &&
      m.message.conversation.projectId === m.projectId;
    if (
      (m.visibility !== "CLIENT_APPROVED" && !inClientChat) ||
      m.kind !== "PHOTO" ||
      !m.projectId ||
      m.project?.clientId !== ctx.clientId
    )
      throw deny();
    if (!(ctx.projectIds ?? []).includes(m.projectId)) throw deny();
    await assertPortalOpen(m.projectId); // 423 while the portal is locked (phase 6 Q17)
    return m;
  }
  // stored PDFs (internal-cost estimates among them) are served only by /api/pdf with its own checks
  if (m.kind === "PDF") throw deny();
  if (m.uploadedById === ctx.userId) return m;
  if (can(ctx, "attendance.reviewExceptions") || can(ctx, "finance.view")) return m;
  // field roles: site photos of their sites only — never selfies, receipts, signatures or hidden photos
  if (m.kind !== "PHOTO" || m.visibility === "HIDDEN") throw deny();
  if (m.projectId && can(ctx, "project.view", { projectId: m.projectId })) return m;
  throw deny();
}
