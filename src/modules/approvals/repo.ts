/**
 * Approvals inbox reads: the open requests the user can decide now (their role is the current step, or OWNER), and
 * the other work that waits for the office and is decided on its own screen (suggested photos, change orders, new
 * phones). The dashboards count from these same functions and filters, so a board never disagrees with its list.
 */
import "server-only";
import { Prisma, type ApprovalSubject } from "@/generated/prisma/client";
import { assertCan, can, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import "./handlers";
import { registry } from "./registry";

export const INBOX_PAGE = 50;
/** Thumbnails shown per card. */
const PHOTOS_SHOWN = 6;

export interface InboxItem {
  id: string;
  subjectType: ApprovalSubject;
  summary: string;
  requestedBy: string | null;
  createdAt: string;
  /** Whole hours since the request was opened (server time). */
  waitingHours: number;
  projectName: string | null;
  href: string;
  amount: string | null;
  /** "Return for changes" is offered. */
  canReturn: boolean;
  /** Evidence of what waits: photos (media ids), or why there is none. */
  photoId: string | null;
  photoIds: string[];
  noPhotoReason: string | null;
}

const hoursSince = (d: Date) => Math.max(0, Math.floor((Date.now() - d.getTime()) / 3_600_000));

const decidableTypes = (ctx: Ctx) =>
  (Object.keys(registry) as ApprovalSubject[]).filter((k) => can(ctx, registry[k]!.permission));

/** The shared filter of the list and its counts. */
const waitingOnMe = (ctx: Ctx, types: string[], projectId?: string) => Prisma.sql`
  FROM "ApprovalRequest" r
  JOIN "ApprovalStep" s ON s."requestId" = r."id" AND s."stepNo" = r."currentStep"
  WHERE r."status" = 'PENDING' AND r."subjectType"::text = ANY(${types})
    AND (${ctx.role} = 'OWNER' OR s."requiredRole"::text = ${ctx.role})
    ${projectId ? Prisma.sql`AND r."projectId" = ${projectId}` : Prisma.empty}`;

/** Oldest first, one page at a time. */
export async function listInbox(
  ctx: Ctx,
  opts: { type?: ApprovalSubject; projectId?: string; page?: number } = {},
): Promise<InboxItem[]> {
  assertCan(ctx, "approvals.view");
  const types = decidableTypes(ctx).filter((t) => !opts.type || t === opts.type);
  if (types.length === 0) return [];
  const ids = await db.$queryRaw<{ id: string }[]>`
    SELECT r."id" ${waitingOnMe(ctx, types, opts.projectId)}
    ORDER BY r."createdAt", r."id"
    LIMIT ${INBOX_PAGE} OFFSET ${(Math.max(1, opts.page ?? 1) - 1) * INBOX_PAGE}`;
  const rows = await db.approvalRequest.findMany({
    where: { id: { in: ids.map((r) => r.id) } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const [users, projects, variances] = await Promise.all([
    db.user.findMany({ where: { id: { in: rows.map((r) => r.requestedById) } }, select: { id: true, name: true } }),
    db.project.findMany({
      where: { id: { in: rows.flatMap((r) => r.projectId ?? []) } },
      select: { id: true, name: true },
    }),
    // the photos of the goods behind an over-plan quantity
    db.varianceRequest.findMany({
      where: { id: { in: rows.filter((r) => r.subjectType === "STOCK_VARIANCE").map((r) => r.subjectId) } },
      select: {
        id: true,
        movement: { select: { media: { where: { kind: "PHOTO", purgedAt: null }, select: { id: true } } } },
      },
    }),
  ]);
  const userName = new Map(users.map((u) => [u.id, u.name]));
  const projectName = new Map(projects.map((p) => [p.id, p.name]));
  const movementPhotos = new Map(variances.map((v) => [v.id, v.movement.media.map((m) => m.id)]));
  return rows.map((r) => {
    const data = (r.data ?? {}) as {
      grandTotal?: string;
      amount?: string;
      overCost?: string | null;
      photoAssetId?: string | null;
      noPhotoReason?: string | null;
    };
    const photoIds = [
      ...new Set([...(data.photoAssetId ? [data.photoAssetId] : []), ...(movementPhotos.get(r.subjectId) ?? [])]),
    ].slice(0, PHOTOS_SHOWN);
    return {
      id: r.id,
      subjectType: r.subjectType,
      summary: r.summary,
      requestedBy: userName.get(r.requestedById) ?? null,
      createdAt: r.createdAt.toISOString(),
      waitingHours: hoursSince(r.createdAt),
      projectName: (r.projectId && projectName.get(r.projectId)) || null,
      href: registry[r.subjectType]!.href({ ...r }),
      amount: data.grandTotal ?? data.amount ?? data.overCost ?? null,
      canReturn: registry[r.subjectType]!.returnable !== false,
      photoId: photoIds[0] ?? null,
      photoIds,
      noPhotoReason: data.noPhotoReason ?? null,
    };
  });
}

/** Requests whose current step this user may decide, counted in SQL per type (exact past any list page). */
export async function inboxCounts(
  ctx: Ctx,
  opts: { projectId?: string } = {},
): Promise<Partial<Record<ApprovalSubject, number>>> {
  if (!can(ctx, "approvals.view")) return {};
  const types = decidableTypes(ctx);
  if (types.length === 0) return {};
  const rows = await db.$queryRaw<{ t: ApprovalSubject; n: number }[]>`
    SELECT r."subjectType" AS t, count(*)::int AS n ${waitingOnMe(ctx, types, opts.projectId)} GROUP BY 1`;
  return Object.fromEntries(rows.map((r) => [r.t, r.n]));
}

/** The request types this user can decide, in the order of the tabs. */
export function inboxTypes(ctx: Ctx): ApprovalSubject[] {
  return can(ctx, "approvals.view") ? decidableTypes(ctx) : [];
}

/** The sites with something waiting, for the site filter. */
export async function inboxSites(ctx: Ctx) {
  assertCan(ctx, "approvals.view");
  const types = decidableTypes(ctx);
  if (types.length === 0) return [];
  return db.$queryRaw<{ id: string; name: string }[]>`
    SELECT p."id", p."name" FROM "Project" p
    WHERE p."id" IN (SELECT r."projectId" ${waitingOnMe(ctx, types)})
    ORDER BY p."name"`;
}

/* ---------- waiting work that is decided on its own screen ---------- */

const photoWhere = (projectId?: string) => ({
  visibility: "PENDING_CLIENT" as const,
  kind: "PHOTO" as const,
  purgedAt: null,
  projectId: projectId ?? { not: null },
});
const changeOrderWhere = (projectId?: string) => ({
  status: "PENDING_CLIENT" as const,
  ...(projectId ? { projectId } : {}),
});
const deviceWhere = { approved: false, revokedAt: null, user: { banned: { not: true } } };

export type OtherQueue = "MEDIA_PUBLISH" | "CHANGE_ORDER" | "DEVICE";

/** How much of each waits, only for the queues this user can act on (a missing key: not theirs). */
export async function otherCounts(
  ctx: Ctx,
  opts: { projectId?: string } = {},
): Promise<Partial<Record<OtherQueue, number>>> {
  const [photos, changeOrders, devices] = await Promise.all([
    can(ctx, "media.publishToClient") ? db.mediaAsset.count({ where: photoWhere(opts.projectId) }) : undefined,
    can(ctx, "changeOrder.manage") ? db.changeOrder.count({ where: changeOrderWhere(opts.projectId) }) : undefined,
    // a phone belongs to a person, not to a site
    can(ctx, "attendance.manage") && !opts.projectId ? db.device.count({ where: deviceWhere }) : undefined,
  ]);
  return {
    ...(photos !== undefined ? { MEDIA_PUBLISH: photos } : {}),
    ...(changeOrders !== undefined ? { CHANGE_ORDER: changeOrders } : {}),
    ...(devices !== undefined ? { DEVICE: devices } : {}),
  };
}

/** Photos the site suggested for the client, per site, the longest waiting first. */
export async function suggestedPhotos(ctx: Ctx, opts: { projectId?: string } = {}) {
  if (!can(ctx, "media.publishToClient")) return [];
  const where = photoWhere(opts.projectId);
  const groups = await db.mediaAsset.groupBy({
    by: ["projectId"],
    where,
    _count: { _all: true },
    _min: { createdAt: true },
    orderBy: { _min: { createdAt: "asc" } },
  });
  return Promise.all(
    groups.map(async (g) => {
      const [project, photos] = await Promise.all([
        db.project.findUniqueOrThrow({ where: { id: g.projectId! }, select: { id: true, name: true } }),
        db.mediaAsset.findMany({
          where: { ...where, projectId: g.projectId },
          orderBy: { createdAt: "asc" },
          take: PHOTOS_SHOWN,
          select: { id: true },
        }),
      ]);
      return {
        project,
        count: g._count._all,
        photoIds: photos.map((p) => p.id),
        waitingHours: hoursSince(g._min.createdAt!),
      };
    }),
  );
}

/** Change orders sent to the client and not answered yet: the office records the answer. */
export async function changeOrdersWaiting(ctx: Ctx, opts: { projectId?: string } = {}) {
  if (!can(ctx, "changeOrder.manage")) return [];
  const rows = await db.changeOrder.findMany({
    where: changeOrderWhere(opts.projectId),
    orderBy: [{ submittedAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      number: true,
      title: true,
      total: true,
      submittedAt: true,
      project: { select: { id: true, name: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    title: r.title,
    total: r.total.toFixed(2),
    project: r.project,
    waitingHours: hoursSince(r.submittedAt!),
  }));
}

/** Phones seen at a check-in that nobody has approved or refused yet. */
export async function devicesWaiting(ctx: Ctx) {
  if (!can(ctx, "attendance.manage")) return [];
  const rows = await db.device.findMany({
    where: deviceWhere,
    orderBy: [{ firstSeenAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      label: true,
      firstSeenAt: true,
      user: { select: { name: true, employee: { select: { id: true } } } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    userName: r.user.name,
    employeeId: r.user.employee?.id ?? null,
    waitingHours: hoursSince(r.firstSeenAt),
  }));
}
