/** Scoped project reads. Every query applies scopedProjectWhere(ctx) (SITE_ENGINEER / CLIENT see memberships only). */
import "server-only";
import { assertCan, can, LIST, scopedProjectWhere, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { Forbidden, NotFound } from "@/lib/errors";
import { dateOnly } from "@/lib/time";
import { toProjectListItem, type ProjectListItem } from "./dto";
import { activationBlockers, canMove, nextStatuses, type ProjectStatus } from "./status";

const listSelect = {
  id: true,
  code: true,
  name: true,
  status: true,
  address: true,
  startDate: true,
  plannedEndDate: true,
  client: { select: { name: true } },
  region: { select: { nameAr: true } },
} as const;

export async function listProjects(
  ctx: Ctx,
  f: { q?: string; status?: ProjectStatus } = {},
): Promise<ProjectListItem[]> {
  assertCan(ctx, "project.view", LIST);
  const q = f.q?.trim();
  const rows = await db.project.findMany({
    where: {
      ...scopedProjectWhere(ctx),
      // cancelled projects were made by mistake: listed only when asked for
      status: f.status ?? { not: "CANCELLED" as const },
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" as const } },
              { code: { contains: q, mode: "insensitive" as const } },
              { client: { name: { contains: q, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    select: listSelect,
    take: 200,
  });
  return rows.map(toProjectListItem);
}

/**
 * 403 for both "not yours" and "does not exist" for scoped roles, so ids cannot be probed.
 * Unscoped roles get a real 404 for unknown ids.
 */
export async function assertProjectAccess(ctx: Ctx, projectId: string): Promise<void> {
  assertCan(ctx, "project.view", { projectId });
  const found = await db.project.findFirst({
    where: { id: projectId, ...scopedProjectWhere(ctx) },
    select: { id: true },
  });
  if (!found) throw ctx.projectIds ? Forbidden() : NotFound("المشروع");
}

export async function countActiveProjects(ctx: Ctx): Promise<number> {
  assertCan(ctx, "project.view", LIST);
  return db.project.count({ where: { status: "ACTIVE", ...scopedProjectWhere(ctx) } });
}

/** Why it was cancelled: kept in the audit log. */
async function cancelReasonOf(projectId: string) {
  const log = await db.auditLog.findFirst({
    where: { entityType: "Project", entityId: projectId, action: "project.cancel" },
    select: { after: true },
  });
  return (log?.after as { reason?: string } | null)?.reason ?? null;
}

/** Staff project header + overview (portal has its own DTOs). */
export async function getProject(ctx: Ctx, projectId: string) {
  await assertProjectAccess(ctx, projectId);
  const p = await db.project.findUniqueOrThrow({
    where: { id: projectId },
    select: {
      id: true,
      code: true,
      name: true,
      status: true,
      address: true,
      lat: true,
      lng: true,
      radiusM: true,
      startDate: true,
      plannedEndDate: true,
      handedOverAt: true,
      createdAt: true,
      client: { select: { id: true, name: true, phone: true } },
      region: { select: { id: true, nameAr: true } },
      estimate: { select: { id: true, number: true, title: true } },
      acceptedVersion: { select: { id: true, versionNo: true, grandTotal: true } },
      milestones: {
        orderBy: { sortOrder: "asc" },
        select: { id: true, label: true, percent: true, amount: true, dueDate: true },
      },
      members: { select: { role: true, user: { select: { id: true, name: true, phone: true } } } },
      _count: { select: { changeOrders: true, contractorAssignments: true } },
    },
  });
  const money = can(ctx, "finance.view");
  const siteEngineers = p.members.filter((m) => m.role === "SITE_ENGINEER").length;
  const [pendingMovements, approvedChangeOrders, cost] = await Promise.all([
    db.stockMovement.count({ where: { store: { projectId }, status: "PENDING_APPROVAL" } }),
    db.changeOrder.aggregate({ where: { projectId, status: "APPROVED" }, _sum: { total: true }, _count: true }),
    money
      ? db.projectCostEntry.groupBy({ by: ["source"], where: { projectId }, _sum: { amount: true } })
      : Promise.resolve([]),
  ]);
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    status: p.status as ProjectStatus,
    nextStatuses: nextStatuses(p.status as ProjectStatus).filter((s) => s !== "CANCELLED"),
    canCancel: canMove(p.status as ProjectStatus, "CANCELLED"),
    cancelReason: p.status === "CANCELLED" ? await cancelReasonOf(projectId) : null,
    activationBlockers: p.status === "PLANNED" ? activationBlockers({ lat: p.lat, lng: p.lng, siteEngineers }) : [],
    address: p.address,
    lat: p.lat?.toFixed(7) ?? null,
    lng: p.lng?.toFixed(7) ?? null,
    radiusM: p.radiusM,
    startDate: p.startDate ? dateOnly(p.startDate) : null,
    plannedEndDate: p.plannedEndDate ? dateOnly(p.plannedEndDate) : null,
    handedOverAt: p.handedOverAt?.toISOString() ?? null,
    client: p.client,
    region: p.region,
    estimate: p.estimate
      ? {
          id: p.estimate.id,
          number: p.estimate.number,
          title: p.estimate.title,
          versionNo: p.acceptedVersion?.versionNo ?? null,
        }
      : null,
    contractValue: money && p.acceptedVersion ? p.acceptedVersion.grandTotal.toFixed(2) : null,
    approvedChangeOrders: {
      count: approvedChangeOrders._count,
      total: money ? (approvedChangeOrders._sum.total?.toFixed(2) ?? "0.00") : null,
    },
    milestones: money
      ? p.milestones.map((m) => ({
          id: m.id,
          label: m.label,
          percent: m.percent?.toFixed(3) ?? null,
          amount: m.amount.toFixed(2),
          dueDate: m.dueDate ? dateOnly(m.dueDate) : null,
        }))
      : [],
    members: p.members.map((m) => ({ role: m.role, userId: m.user.id, name: m.user.name, phone: m.user.phone })),
    counts: {
      changeOrders: p._count.changeOrders,
      contractors: p._count.contractorAssignments,
      pendingMovements,
    },
    costs: money ? cost.map((c) => ({ source: c.source, amount: c._sum.amount?.toFixed(2) ?? "0.00" })) : null,
  };
}
export type ProjectDto = Awaited<ReturnType<typeof getProject>>;

/** ACCEPTED estimate versions that have no project yet (the "new project" picker). */
export async function acceptedVersionOptions(ctx: Ctx) {
  assertCan(ctx, "project.manage");
  const rows = await db.estimateVersion.findMany({
    where: {
      status: "ACCEPTED",
      projects: { none: { status: { not: "CANCELLED" } } },
      estimate: { clientId: { not: null } },
    },
    orderBy: { acceptedAt: "desc" },
    take: 100,
    select: {
      id: true,
      versionNo: true,
      grandTotal: true,
      estimate: { select: { number: true, title: true, client: { select: { id: true, name: true } } } },
    },
  });
  return rows.map((v) => ({
    versionId: v.id,
    label: `${v.estimate.number ?? ""} — ${v.estimate.title} (${v.estimate.client?.name ?? ""})`,
    clientId: v.estimate.client?.id ?? null,
    grandTotal: v.grandTotal.toFixed(2),
  }));
}

/** The project made from an accepted version, if this user can see it (the estimate links to it). */
export async function projectOfVersion(ctx: Ctx, versionId: string): Promise<{ id: string; code: string } | null> {
  if (!can(ctx, "project.view", LIST)) return null;
  return db.project.findFirst({
    where: { acceptedVersionId: versionId, status: { not: "CANCELLED" }, ...scopedProjectWhere(ctx) },
    select: { id: true, code: true },
  });
}

/** Users who can join a project's team, by member role. */
export async function teamCandidates(ctx: Ctx, projectId: string) {
  assertCan(ctx, "project.members");
  const p = await db.project.findUnique({
    where: { id: projectId },
    select: { client: { select: { portalUserId: true } } },
  });
  if (!p) throw NotFound("المشروع");
  const users = await db.user.findMany({
    where: {
      banned: false,
      OR: [
        { role: { in: ["MANAGER", "OWNER", "SITE_ENGINEER", "STOREKEEPER", "ACCOUNTANT"] } },
        ...(p.client.portalUserId ? [{ id: p.client.portalUserId }] : []),
      ],
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true, role: true },
    take: 300,
  });
  return users;
}

/** Other projects a transfer can go to (active, not this one). */
export async function transferTargets(ctx: Ctx, fromProjectId: string) {
  assertCan(ctx, "stock.transfer");
  return db.project.findMany({
    where: { id: { not: fromProjectId }, status: { in: ["PLANNED", "ACTIVE", "ON_HOLD"] } },
    orderBy: { code: "asc" },
    select: { id: true, code: true, name: true },
  });
}

export async function clientOptionsForProjects(ctx: Ctx) {
  assertCan(ctx, "project.manage");
  return db.client.findMany({
    where: { stage: { not: "LOST" } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, code: true },
    take: 500,
  });
}

export async function regionOptions() {
  return db.region.findMany({
    where: { isActive: true },
    orderBy: { nameAr: "asc" },
    select: { id: true, nameAr: true },
  });
}
