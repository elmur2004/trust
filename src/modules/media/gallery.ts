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
import { addDays, cairoTimeToUtc, workDateOf } from "@/lib/time";
import { notifyUsers } from "@/modules/notifications/service";
import { getSettings } from "@/modules/settings/service";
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
});

/** Gallery photos of a project for staff and field members (no selfies, receipts or purged files). */
export async function projectPhotos(
  ctx: Ctx,
  projectId: string,
  f: { visibility?: "INTERNAL" | "PENDING_CLIENT" | "CLIENT_APPROVED" | "HIDDEN"; from?: string; to?: string } = {},
) {
  assertCan(ctx, "project.view", { projectId });
  if (ctx.role === "CLIENT") throw Forbidden(); // clients read approved photos through the portal DTOs only
  const visibility = f.visibility === "HIDDEN" && !can(ctx, "media.publishToClient") ? undefined : f.visibility;
  return db.mediaAsset.findMany({
    where: {
      projectId,
      kind: "PHOTO",
      purgedAt: null,
      ...(visibility ? { visibility } : { visibility: { not: "HIDDEN" } }),
      ...(f.from || f.to
        ? {
            takenAt: {
              ...(f.from ? { gte: cairoTimeToUtc(f.from, "00:00") } : {}),
              ...(f.to ? { lt: cairoTimeToUtc(addDays(f.to, 1), "00:00") } : {}),
            },
          }
        : {}),
    },
    orderBy: [{ takenAt: "desc" }, { id: "desc" }],
    take: 500,
    select: {
      id: true,
      takenAt: true,
      visibility: true,
      caption: true,
      width: true,
      height: true,
      task: { select: { title: true } },
      dailyReport: { select: { workDate: true } },
      publication: { select: { caption: true, createdAt: true } },
    },
  });
}

/** "نشر للعميل": selected internal photos become CLIENT_APPROVED together, with a card in the client chat. */
export async function publishToClient(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "media.publishToClient");
  const i = publishInput.parse(raw);
  const ids = [...new Set(i.mediaIds)].sort();
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      { id: string; projectId: string | null; kind: string; visibility: string; purgedAt: Date | null }[]
    >`
      SELECT "id", "projectId", "kind"::text AS "kind", "visibility"::text AS "visibility", "purgedAt"
      FROM "MediaAsset" WHERE "id" = ANY(${ids}) ORDER BY "id" FOR UPDATE`;
    if (rows.length !== ids.length) throw NotFound("الصورة");
    for (const r of rows)
      if (r.projectId !== i.projectId || r.kind !== "PHOTO" || r.purgedAt)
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
      data: { visibility: "CLIENT_APPROVED", approvedById: ctx.userId, approvedAt: now, publicationId: pub.id },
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
    if (project.client.portalUserId)
      await notifyUsers(tx, [project.client.portalUserId], {
        type: "media.published",
        title: "صور جديدة من الموقع",
        body: i.caption ?? `${fresh.length} صورة`,
        url: "/portal/gallery",
      });
    await audit(tx, {
      actorId: ctx.userId,
      action: "media.publish",
      entityType: "MediaPublication",
      entityId: pub.id,
      after: { projectId: i.projectId, mediaIds: fresh, caption: i.caption },
    });
    return { publicationId: pub.id, published: fresh.length };
  });
}

const visibilityInput = z.object({ mediaId: id });

async function setVisibility(
  ctx: Ctx,
  raw: unknown,
  action: "media.unpublish" | "media.hide" | "media.suggest",
  allowed: string[],
  next: "INTERNAL" | "HIDDEN" | "PENDING_CLIENT",
) {
  const { mediaId } = visibilityInput.parse(raw);
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      { projectId: string | null; kind: string; visibility: string; uploadedById: string }[]
    >`
      SELECT "projectId", "kind"::text AS "kind", "visibility"::text AS "visibility", "uploadedById"
      FROM "MediaAsset" WHERE "id" = ${mediaId} FOR UPDATE`;
    const m = rows[0];
    if (!m || !m.projectId || m.kind !== "PHOTO") throw NotFound("الصورة");
    if (action === "media.suggest") assertCan(ctx, "media.upload", { projectId: m.projectId });
    else assertCan(ctx, "media.publishToClient");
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

const zipInput = z.object({ projectId: id, mediaIds: z.array(id).max(1000).optional() });

/**
 * ZIP entries: staff (media.download) get the stored copies of the selected site photos; a client gets the
 * watermarked copies of CLIENT_APPROVED photos of their own project only. Capped by `media.zipMaxFiles` (Q14).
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
  const s = await getSettings(db, ["media.zipMaxFiles"]);
  const rows = await db.mediaAsset.findMany({
    where: {
      projectId: i.projectId,
      kind: "PHOTO",
      purgedAt: null,
      ...(i.mediaIds ? { id: { in: i.mediaIds } } : {}),
      ...(client ? { visibility: "CLIENT_APPROVED" } : { visibility: { not: "HIDDEN" } }),
    },
    orderBy: [{ takenAt: "asc" }, { id: "asc" }],
    select: { id: true, storageKey: true, watermarkKey: true, takenAt: true },
  });
  if (i.mediaIds && rows.length !== new Set(i.mediaIds).size) throw NotFound("الصورة");
  if (rows.length === 0) throw Validation("مفيش صور", [{ message: "NO_PHOTOS" }]);
  if (rows.length > Number(s["media.zipMaxFiles"]))
    throw Validation(`اختار ${Number(s["media.zipMaxFiles"])} صورة أو أقل`, [{ message: "ZIP_TOO_MANY" }]);
  const names = entryNames(project.code, rows);
  return {
    name: `${project.code.replace(/[^0-9A-Za-z_-]/g, "")}-photos.zip`,
    entries: rows.map((m, k) => ({
      name: names[k]!,
      date: m.takenAt ?? undefined,
      load: async () => storage.get(client ? await clientCopyKey(m) : m.storageKey),
    })),
  };
}

/** May this user pick photos for the client? (UI helper.) */
export const canPublish = (ctx: Ctx) => can(ctx, "media.publishToClient");
