/**
 * Media uploads and access: images (normalised to WebP) and documents. Files live in the StorageDriver under
 * media/{yyyy}/{mm}/{id}.… — never under /public.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import type { MediaKind } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { assertCan, can, isScoped, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { Conflict, Forbidden, NotFound, Validation } from "@/lib/errors";
import { storage } from "@/lib/storage";
import { staffMayOpenChat } from "@/modules/chat/access";
import { assertPortalOpen } from "@/modules/portal/lock";
import { cleanFileName, DOCUMENT_TYPES, MAX_DOCUMENT_BYTES, sniffDocument } from "./documents";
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
  /** Picked from the phone's photos, not taken by the camera in the app: shown as such, never proof of presence. */
  fromLibrary?: boolean;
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
        // the shutter's time by the phone's clock; one that claims the future is wrong, the server's is used
        takenAt: i.takenAt && new Date(i.takenAt) <= new Date(now.getTime() + 5 * 60_000) ? new Date(i.takenAt) : now,
        lat: i.lat ?? null,
        lng: i.lng ?? null,
        visibility: "INTERNAL",
        uploadedById: ctx.userId,
        clientMutationId: i.clientMutationId ?? null,
        projectId: i.projectId,
        fromLibrary: i.fromLibrary ?? false,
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

export interface FileInput {
  data: Buffer;
  /** What the browser says; images must also decode, documents are recognised by their bytes. */
  mime: string;
  fileName?: string | null;
  /** RECEIPT and DOCUMENT accept a PDF/XLSX/DOCX/DWG as well as an image; PHOTO accepts images only. */
  kind: "PHOTO" | "RECEIPT" | "DOCUMENT";
  /** What the file belongs to: at most one of the three. */
  projectId?: string | null;
  clientId?: string | null;
  siteVisitId?: string | null;
  clientMutationId?: string | null;
  fromLibrary?: boolean;
}

/** Who may add a file to what. The record that uses the file (a payment, a bill, a message) checks its own permission. */
async function assertMayUpload(ctx: Ctx, i: Pick<FileInput, "kind" | "projectId" | "clientId" | "siteVisitId">) {
  if ([i.projectId, i.clientId, i.siteVisitId].filter(Boolean).length > 1)
    throw Validation("الملف بيتربط بحاجة واحدة بس", [{ message: "ONE_TARGET" }]);
  if (i.projectId) {
    if (ctx.role !== "CLIENT") return assertCan(ctx, "media.upload", { projectId: i.projectId });
    // a client attaches photos and documents in their own project's chat, while the portal is open
    assertCan(ctx, "media.clientUpload", { projectId: i.projectId });
    if (i.kind === "RECEIPT") throw Forbidden();
    return assertPortalOpen(i.projectId);
  }
  if (i.clientId) {
    assertCan(ctx, i.kind === "RECEIPT" ? "finance.manage" : "client.manage");
    if (!(await db.client.findUnique({ where: { id: i.clientId }, select: { id: true } }))) throw NotFound("العميل");
    return;
  }
  if (i.siteVisitId) {
    const v = await db.siteVisit.findUnique({ where: { id: i.siteVisitId }, select: { engineerId: true } });
    if (can(ctx, "client.manage")) {
      if (!v) throw NotFound("المعاينة");
      return;
    }
    // the same answer for a missing visit and for somebody else's
    if (!v?.engineerId || !can(ctx, "visit.viewOwn", { ownerUserId: v.engineerId })) throw Forbidden();
    return;
  }
  // not tied to a project or client yet: a supplier bill, a contractor's or client's payment receipt
  if (i.kind === "PHOTO") throw Validation("الصورة لازم تتربط بموقع أو معاينة", [{ message: "TARGET_REQUIRED" }]);
  assertCan(ctx, "finance.manage");
}

/** Stores one attachment (image or document) for the staff app or the portal. Idempotent by clientMutationId. */
export async function uploadFile(ctx: Ctx, i: FileInput) {
  await assertMayUpload(ctx, i);
  const again = await replay(ctx, i.clientMutationId);
  if (again) return again;
  const isImage = (ACCEPTED_IMAGE_MIME as readonly string[]).includes(i.mime);
  const links = {
    projectId: i.projectId ?? null,
    clientId: i.clientId ?? null,
    siteVisitId: i.siteVisitId ?? null,
    uploadedById: ctx.userId,
    clientMutationId: i.clientMutationId ?? null,
    visibility: "INTERNAL" as const,
    fromLibrary: i.fromLibrary ?? true,
  };
  let keys: string[] = [];
  try {
    if (isImage) {
      const img = await storeImage(i.data, i.mime, "media");
      keys = [img.storageKey, img.thumbKey];
      const m = await db.mediaAsset.create({
        data: {
          ...links,
          ...img,
          kind: i.kind === "DOCUMENT" ? "PHOTO" : i.kind,
          // the client's files are found by name; site photos are not named
          fileName: i.clientId && i.fileName ? cleanFileName(i.fileName, "webp") : null,
          mime: "image/webp",
          takenAt: new Date(),
        },
        select: { id: true, kind: true },
      });
      return { mediaId: m.id, kind: m.kind, replay: false };
    }
    if (i.kind === "PHOTO") throw Validation("نوع الملف مش صورة", [{ message: "NOT_AN_IMAGE" }]);
    if (i.data.byteLength === 0 || i.data.byteLength > MAX_DOCUMENT_BYTES)
      throw Validation("حجم الملف مش مسموح", [{ message: "FILE_TOO_LARGE" }]);
    const ext = sniffDocument(i.data);
    if (!ext) throw Validation("نوع الملف مش مسموح", [{ message: "FILE_TYPE" }]);
    const now = new Date();
    const id = randomUUID().replaceAll("-", "");
    const key = `media/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${id}.${ext}`;
    keys = [key];
    await storage.put(key, i.data);
    const m = await db.mediaAsset.create({
      data: {
        ...links,
        kind: i.kind,
        storageKey: key,
        fileName: cleanFileName(i.fileName, ext),
        mime: DOCUMENT_TYPES[ext],
        sizeBytes: i.data.byteLength,
      },
      select: { id: true, kind: true },
    });
    return { mediaId: m.id, kind: m.kind, replay: false };
  } catch (e) {
    await Promise.allSettled(keys.map((k) => storage.remove(k)));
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
 * The goods photo or the signature of a stock movement opens for whoever may see that store (the site's people, and
 * the storekeeper for every store). Supplier bills and custody receipts are never linked to a movement this way.
 */
async function isStockProofFor(ctx: Ctx, mediaId: string) {
  const mv = await db.stockMovement.findFirst({
    where: { OR: [{ signatureAssetId: mediaId }, { media: { some: { id: mediaId } } }] },
    select: { store: { select: { projectId: true } } },
  });
  if (!mv) return false;
  if (can(ctx, "inventory.view")) return true;
  return !!mv.store.projectId && can(ctx, "stock.view", { projectId: mv.store.projectId });
}

/**
 * A file added to a client by mistake leaves the client's card. The row and the file stay (the office can still open it
 * from the audit log); a payment receipt belongs to its payment and is not removed here.
 */
export async function hideClientFile(ctx: Ctx, mediaId: string) {
  assertCan(ctx, "client.manage");
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "MediaAsset" WHERE "id" = ${mediaId} FOR UPDATE`;
    const m = await tx.mediaAsset.findUnique({
      where: { id: mediaId },
      select: { clientId: true, kind: true, visibility: true, fileName: true },
    });
    if (!m?.clientId || m.kind === "RECEIPT") throw NotFound("الملف");
    if (m.visibility !== "HIDDEN") {
      await tx.mediaAsset.update({ where: { id: mediaId }, data: { visibility: "HIDDEN" } });
      await audit(tx, {
        actorId: ctx.userId,
        action: "client.file.hide",
        entityType: "Client",
        entityId: m.clientId,
        before: { mediaId, fileName: m.fileName },
      });
    }
    return { clientId: m.clientId };
  });
}

/**
 * Who may read a file: the uploader; office roles (O, M, A); the engineer or designer a site visit is assigned to;
 * scoped site roles the photos of their own projects (never selfies or custody receipts), what is attached in the
 * chats they are in, and the proof of the stock movements of a store they may see; clients only CLIENT_APPROVED
 * photos, what is attached in their own client chat, and their own uploads (the portal lock is checked here too: 423).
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
      fileName: true,
      visibility: true,
      uploadedById: true,
      projectId: true,
      watermarkKey: true,
      takenAt: true,
      purgedAt: true,
      project: { select: { clientId: true } },
      siteVisit: { select: { engineerId: true } },
      message: { select: { deletedAt: true, conversation: { select: { kind: true, projectId: true } } } },
    },
  });
  const deny = () => (isScoped(ctx.role) ? Forbidden() : NotFound("الملف"));
  if (!m) throw deny();
  const chat = m.message && !m.message.deletedAt ? m.message.conversation : null;
  if (ctx.role === "CLIENT") {
    // approved gallery photos, a file attached in the project's client chat (phase 7 Q17), or their own upload
    const inClientChat = chat?.kind === "CLIENT" && chat.projectId === m.projectId && m.visibility !== "HIDDEN";
    const mine = m.uploadedById === ctx.userId && !m.message;
    const allowedKind = m.kind === "PHOTO" || (m.kind === "DOCUMENT" && (inClientChat || mine));
    if (
      !allowedKind ||
      (m.visibility !== "CLIENT_APPROVED" && !inClientChat && !mine) ||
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
  if (m.siteVisit?.engineerId && can(ctx, "visit.viewOwn", { ownerUserId: m.siteVisit.engineerId })) return m;
  // field roles: site photos, chat files and stock proof of what they may see — never selfies, receipts or hidden
  if (m.visibility === "HIDDEN") throw deny();
  if (!m.message && (await isStockProofFor(ctx, m.id))) return m;
  if (!m.projectId) throw deny();
  if (m.message) {
    // what was sent in a chat follows that chat: gone with a deleted message, and only for who may open it
    const readable = m.kind === "PHOTO" || m.kind === "DOCUMENT";
    if (readable && chat?.projectId === m.projectId && (await staffMayOpenChat(ctx, m.projectId, chat.kind))) return m;
    throw deny();
  }
  if (m.kind === "PHOTO" && can(ctx, "project.view", { projectId: m.projectId })) return m;
  throw deny();
}
