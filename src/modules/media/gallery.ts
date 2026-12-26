/**
 * Project gallery (docs/modules/10-chat-media.md "Approval for client"): the manager selects internal photos and
 * publishes them ("نشر للعميل") with a caption and a card in the client chat; clients only ever get watermarked
 * copies of CLIENT_APPROVED photos of their own project (DB CHECK media_client_approved + readableMedia).
 */
import "server-only";
import { z } from "zod";
import { assertCan, can, type Ctx } from "@/lib/auth/permissions";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { Conflict, Forbidden, NotFound, Validation } from "@/lib/errors";
import { storage } from "@/lib/storage";
import { addDays, cairoTimeToUtc, todayCairo, workDateOf } from "@/lib/time";
import { notifyUsers } from "@/modules/notifications/service";
import { activeLock } from "@/modules/portal/lock";
import { getSettings } from "@/modules/settings/service";
import { GALLERY_PAGE } from "./links";
import { watermarkImage } from "./process";
import { entryNames, type ZipEntry } from "./zip";

const id = z.string().min(1).max(64);
const publishInput = z.object({
  projectId: id,
  mediaIds: z.array(id).min(1).max(200),
  caption: z
    .string()
    .trim()
    .max(300)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null)),
  /** The section of the accepted estimate these photos show (optional). */
  estimateSectionId: id.optional().nullable(),
});

export interface PhotoFilter {
  visibility?: "INTERNAL" | "PENDING_CLIENT" | "CLIENT_APPROVED" | "HIDDEN";
  from?: string;
  to?: string;
}

/**
 * Who uploaded files here as a client. What a client sends (a chat photo of a problem or of a transfer) is theirs:
 * it is never shown in the gallery, zipped, suggested or published.
 */
async function clientUploaders(projectId: string) {
  const who = await db.mediaAsset.findMany({
    where: { projectId },
    distinct: ["uploadedById"],
    select: { uploadedById: true },
  });
  const clients = await db.user.findMany({
    where: { id: { in: who.map((w) => w.uploadedById) }, role: "CLIENT" },
    select: { id: true },
  });
  return clients.map((c) => c.id);
}

/**
 * The site photos of a project (no selfies, receipts, purged files or client uploads). The photo of a deleted chat
 * message leaves too, unless the office had already published it: that one stays until the office takes it back.
 */
async function sitePhotos(projectId: string) {
  return {
    projectId,
    kind: "PHOTO" as const,
    purgedAt: null,
    uploadedById: { notIn: await clientUploaders(projectId) },
    OR: [{ messageId: null }, { message: { deletedAt: null } }, { visibility: "CLIENT_APPROVED" as const }],
  };
}

const cairoDays = (from?: string, to?: string) =>
  from || to
    ? {
        takenAt: {
          ...(from ? { gte: cairoTimeToUtc(from, "00:00") } : {}),
          ...(to ? { lt: cairoTimeToUtc(addDays(to, 1), "00:00") } : {}),
        },
      }
    : {};

async function galleryWhere(ctx: Ctx, projectId: string, f: PhotoFilter) {
  assertCan(ctx, "project.view", { projectId });
  if (ctx.role === "CLIENT") throw Forbidden(); // clients read approved photos through the portal DTOs only
  const visibility = f.visibility === "HIDDEN" && !can(ctx, "media.publishToClient") ? undefined : f.visibility;
  return {
    ...(await sitePhotos(projectId)),
    ...(visibility ? { visibility } : { visibility: { not: "HIDDEN" as const } }),
    ...cairoDays(f.from, f.to),
  };
}

/** Gallery photos for staff and field members, newest first; `take` grows with "show older" (no cap). */
export async function projectPhotos(ctx: Ctx, projectId: string, f: PhotoFilter & { take?: number } = {}) {
  return db.mediaAsset.findMany({
    where: await galleryWhere(ctx, projectId, f),
    orderBy: [{ takenAt: "desc" }, { id: "desc" }],
    take: f.take ?? GALLERY_PAGE,
    select: {
      id: true,
      takenAt: true,
      visibility: true,
      caption: true,
      width: true,
      height: true,
      fromLibrary: true,
      messageId: true,
      task: { select: { title: true } },
      dailyReport: { select: { workDate: true } },
      publication: { select: { caption: true, createdAt: true } },
    },
  });
}

export const countPhotos = async (ctx: Ctx, projectId: string, f: PhotoFilter = {}) =>
  db.mediaAsset.count({ where: await galleryWhere(ctx, projectId, f) });

/** Today's photos of a site for the engineer's phone, with the upload's id so queued marks can point at them. */
export async function dayPhotos(ctx: Ctx, projectId: string) {
  assertCan(ctx, "media.upload", { projectId });
  const today = todayCairo();
  return db.mediaAsset.findMany({
    where: { ...(await sitePhotos(projectId)), visibility: { not: "HIDDEN" }, ...cairoDays(today, today) },
    orderBy: [{ takenAt: "desc" }, { id: "desc" }],
    select: { id: true, clientMutationId: true, visibility: true },
  });
}

/** The sections (بنود) of the accepted estimate a published photo can be filed under. */
export async function publishSections(ctx: Ctx, projectId: string) {
  assertCan(ctx, "media.publishToClient");
  const p = await db.project.findUnique({ where: { id: projectId }, select: { acceptedVersionId: true } });
  if (!p?.acceptedVersionId) return [];
  const rows = await db.estimateSection.findMany({
    where: { versionId: p.acceptedVersionId },
    orderBy: { sortOrder: "asc" },
    select: { id: true, titleAr: true },
  });
  return rows.map((r) => ({ id: r.id, title: r.titleAr }));
}

/** "نشر للعميل": selected internal photos become CLIENT_APPROVED together, with a card in the client chat. */
export async function publishToClient(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "media.publishToClient");
  const i = publishInput.parse(raw);
  const ids = [...new Set(i.mediaIds)].sort();
  if (i.estimateSectionId && !(await publishSections(ctx, i.projectId)).some((s) => s.id === i.estimateSectionId))
    throw Validation("البند مش من مقايسة المشروع", [{ message: "SECTION_NOT_IN_ESTIMATE" }]);
  const clients = await clientUploaders(i.projectId);
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      {
        id: string;
        projectId: string | null;
        kind: string;
        visibility: string;
        purgedAt: Date | null;
        uploadedById: string;
        messageId: string | null;
      }[]
    >`
      SELECT "id", "projectId", "kind"::text AS "kind", "visibility"::text AS "visibility", "purgedAt", "uploadedById",
             "messageId"
      FROM "MediaAsset" WHERE "id" = ANY(${ids}) ORDER BY "id" FOR UPDATE`;
    // a photo whose message was deleted is not publishable any more
    const removed = new Set(
      (
        await tx.message.findMany({
          where: { id: { in: rows.flatMap((r) => (r.messageId ? [r.messageId] : [])) }, deletedAt: { not: null } },
          select: { id: true },
        })
      ).map((m) => m.id),
    );
    if (rows.length !== ids.length) throw NotFound("الصورة");
    for (const r of rows)
      if (
        r.projectId !== i.projectId ||
        r.kind !== "PHOTO" ||
        r.purgedAt ||
        clients.includes(r.uploadedById) ||
        (r.visibility !== "CLIENT_APPROVED" && r.messageId && removed.has(r.messageId))
      )
        throw Validation("فيه ملف مش صورة من الموقع ده", [{ message: "NOT_A_SITE_PHOTO" }]);
    const fresh = rows.filter((r) => r.visibility !== "CLIENT_APPROVED").map((r) => r.id);
    if (fresh.length === 0) throw Conflict("ALREADY_PUBLISHED", "الصور دي منشورة للعميل بالفعل");
    const pub = await tx.mediaPublication.create({
      data: { projectId: i.projectId, caption: i.caption, createdById: ctx.userId },
      select: { id: true },
    });
    const now = new Date();
    await tx.mediaAsset.updateMany({
      where: { id: { in: fresh } },
      data: {
        visibility: "CLIENT_APPROVED",
        approvedById: ctx.userId,
        approvedAt: now,
        publicationId: pub.id,
        ...(i.estimateSectionId ? { estimateSectionId: i.estimateSectionId } : {}),
      },
    });
    // the card in the client chat (the conversation is created on first use; chat UI arrives in phase 7)
    const conv = await tx.conversation.upsert({
      where: { projectId_kind: { projectId: i.projectId, kind: "CLIENT" } },
      update: {},
      create: { projectId: i.projectId, kind: "CLIENT" },
      select: { id: true },
    });
    const msg = await tx.message.create({
      data: {
        conversationId: conv.id,
        authorId: ctx.userId,
        body: i.caption,
        card: { type: "photos_published", publicationId: pub.id, count: fresh.length, caption: i.caption },
      },
      select: { id: true },
    });
    await tx.mediaPublication.update({ where: { id: pub.id }, data: { messageId: msg.id } });
    const project = await tx.project.findUniqueOrThrow({
      where: { id: i.projectId },
      select: { client: { select: { portalUserId: true } } },
    });
    // while the portal is locked the client only hears about the invoice; the card is there when it opens again
    if (project.client.portalUserId && !(await activeLock(i.projectId, now, tx)))
      await notifyUsers(tx, [project.client.portalUserId], {
        type: "media.published",
        title: "صور جديدة من الموقع",
        body: i.caption ?? `${fresh.length} صورة`,
        url: `/projects/${i.projectId}/photos`, // opens the portal gallery for the client
      });
    await audit(tx, {
      actorId: ctx.userId,
      action: "media.publish",
      entityType: "MediaPublication",
      entityId: pub.id,
      after: {
        projectId: i.projectId,
        mediaIds: fresh,
        caption: i.caption,
        estimateSectionId: i.estimateSectionId ?? null,
      },
    });
    return { publicationId: pub.id, published: fresh.length };
  });
}

const visibilityInput = z.object({ mediaId: id });
type Change = "media.unpublish" | "media.hide" | "media.suggest" | "media.unsuggest";

async function setVisibility(
  ctx: Ctx,
  raw: unknown,
  action: Change,
  allowed: string[],
  next: "INTERNAL" | "HIDDEN" | "PENDING_CLIENT",
) {
  const { mediaId } = visibilityInput.parse(raw);
  const fromSite = action === "media.suggest" || action === "media.unsuggest";
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      { projectId: string | null; kind: string; visibility: string; uploadedById: string }[]
    >`
      SELECT "projectId", "kind"::text AS "kind", "visibility"::text AS "visibility", "uploadedById"
      FROM "MediaAsset" WHERE "id" = ${mediaId} FOR UPDATE`;
    const m = rows[0];
    if (!m || !m.projectId || m.kind !== "PHOTO") throw NotFound("الصورة");
    if (fromSite) {
      assertCan(ctx, "media.upload", { projectId: m.projectId });
      if ((await clientUploaders(m.projectId)).includes(m.uploadedById)) throw NotFound("الصورة");
      if (await tx.mediaAsset.count({ where: { id: mediaId, message: { deletedAt: { not: null } } } }))
        throw NotFound("الصورة");
      // the manager decided already: a mark sent late from the site changes nothing
      if (m.visibility === "CLIENT_APPROVED") return { mediaId, visibility: m.visibility, replay: true };
    } else assertCan(ctx, "media.publishToClient");
    if (m.visibility === next) return { mediaId, visibility: next, replay: true };
    if (!allowed.includes(m.visibility)) throw Conflict("MEDIA_STATE", "الصورة مش في حالة تسمح");
    await tx.mediaAsset.update({ where: { id: mediaId }, data: { visibility: next } });
    await audit(tx, {
      actorId: ctx.userId,
      action,
      entityType: "MediaAsset",
      entityId: mediaId,
      before: { visibility: m.visibility },
      after: { visibility: next },
    });
    return { mediaId, visibility: next, replay: false };
  });
}

/** The client stops seeing it (the publication record stays). */
export const unpublish = (ctx: Ctx, raw: unknown) =>
  setVisibility(ctx, raw, "media.unpublish", ["CLIENT_APPROVED"], "INTERNAL");
/** Removed from the gallery (and from the client); the file is kept. */
export const hidePhoto = (ctx: Ctx, raw: unknown) =>
  setVisibility(ctx, raw, "media.hide", ["INTERNAL", "PENDING_CLIENT", "CLIENT_APPROVED"], "HIDDEN");
/** The engineer suggests a photo for the client (the manager still publishes). */
export const suggestForClient = (ctx: Ctx, raw: unknown) =>
  setVisibility(ctx, raw, "media.suggest", ["INTERNAL"], "PENDING_CLIENT");
/** Back to the gallery after hiding. */
export const unhidePhoto = (ctx: Ctx, raw: unknown) =>
  setVisibility(ctx, raw, "media.unpublish", ["HIDDEN"], "INTERNAL");

const suggestInput = z
  .object({
    mediaId: id.optional(),
    /** The clientMutationId of an upload that was still on the phone when the photo was marked. */
    photoMutationId: z.string().uuid().optional(),
    suggested: z.boolean(),
  })
  .refine((v) => !!v.mediaId !== !!v.photoMutationId, { message: "ONE_PHOTO" });

/** The mark from the site: sets or takes back the suggestion. Setting a state twice is harmless (outbox replays). */
export async function suggestFromSite(ctx: Ctx, raw: unknown) {
  const i = suggestInput.parse(raw);
  const mediaId =
    i.mediaId ??
    (await db.mediaAsset.findUnique({ where: { clientMutationId: i.photoMutationId! }, select: { id: true } }))?.id;
  if (!mediaId) throw NotFound("الصورة");
  return i.suggested
    ? suggestForClient(ctx, { mediaId })
    : setVisibility(ctx, { mediaId }, "media.unsuggest", ["PENDING_CLIENT"], "INTERNAL");
}

/** The watermarked client copy, generated once and cached in `watermarkKey`. */
export async function clientCopyKey(m: {
  id: string;
  storageKey: string;
  watermarkKey: string | null;
  takenAt: Date | null;
}) {
  if (m.watermarkKey) return m.watermarkKey;
  const key = m.storageKey.replace(/\.webp$/, ".wm.webp");
  const bytes = await watermarkImage(await storage.get(m.storageKey), workDateOf(m.takenAt ?? new Date()));
  await storage.put(key, bytes);
  await db.mediaAsset.updateMany({ where: { id: m.id, watermarkKey: null }, data: { watermarkKey: key } });
  return key;
}

const zipInput = z.object({
  projectId: id,
  mediaIds: z.array(id).max(1000).optional(),
  part: z.coerce.number().int().min(1).optional(),
});

/** How many photos one ZIP may hold (`media.zipMaxFiles`). */
export async function zipMaxFiles() {
  const s = await getSettings(db, ["media.zipMaxFiles"]);
  return Math.max(1, Number(s["media.zipMaxFiles"]));
}

/**
 * ZIP entries: staff (media.download) get the stored copies of the selected site photos; a client gets the
 * watermarked copies of CLIENT_APPROVED photos of their own project only. One ZIP holds at most
 * `media.zipMaxFiles` photos (Q14); a bigger download is asked for in numbered parts, oldest first.
 */
export async function zipEntries(ctx: Ctx, raw: unknown): Promise<{ name: string; entries: ZipEntry[] }> {
  const i = zipInput.parse(raw);
  assertCan(ctx, "media.download", { projectId: i.projectId });
  const client = ctx.role === "CLIENT";
  const project = await db.project.findUnique({ where: { id: i.projectId }, select: { code: true, clientId: true } });
  if (!project || (client && project.clientId !== ctx.clientId)) throw NotFound("المشروع");
  if (client) {
    const { assertPortalOpen } = await import("@/modules/portal/lock");
    await assertPortalOpen(i.projectId);
  }
  const max = await zipMaxFiles();
  const where = {
    ...(await sitePhotos(i.projectId)),
    ...(i.mediaIds ? { id: { in: i.mediaIds } } : {}),
    ...(client ? { visibility: "CLIENT_APPROVED" as const } : { visibility: { not: "HIDDEN" as const } }),
  };
  const total = await db.mediaAsset.count({ where });
  if (i.mediaIds && total !== new Set(i.mediaIds).size) throw NotFound("الصورة");
  if (total === 0) throw Validation("مفيش صور", [{ message: "NO_PHOTOS" }]);
  if (total > max && !i.part)
    throw Validation(`نزّل الصور على أجزاء، كل جزء ${max} صورة`, [{ message: "ZIP_TOO_MANY" }]);
  const skip = ((i.part ?? 1) - 1) * max;
  if (skip >= total) throw NotFound("الجزء");
  const rows = await db.mediaAsset.findMany({
    where,
    orderBy: [{ takenAt: "asc" }, { id: "asc" }],
    skip,
    take: max,
    select: { id: true, storageKey: true, watermarkKey: true, takenAt: true },
  });
  const names = entryNames(project.code, rows, skip);
  const suffix = i.part && total > max ? `-part-${i.part}` : "";
  return {
    name: `${project.code.replace(/[^0-9A-Za-z_-]/g, "")}-photos${suffix}.zip`,
    entries: rows.map((m, k) => ({
      name: names[k]!,
      date: m.takenAt ?? undefined,
      load: async () => storage.get(client ? await clientCopyKey(m) : m.storageKey),
    })),
  };
}

/** May this user pick photos for the client? (UI helper.) */
export const canPublish = (ctx: Ctx) => can(ctx, "media.publishToClient");
