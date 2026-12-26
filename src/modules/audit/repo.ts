import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { addDays, cairoTimeToUtc } from "@/lib/time";
import { describeRecords } from "./records";

export interface AuditRow {
  id: string;
  at: string;
  action: string;
  actorName: string | null;
  entityType: string;
  entityId: string;
  entityLabel: string | null;
  /** The page that shows the record, when there is one. */
  href: string | null;
  /** Where the request came from: the owner only. */
  ip?: string | null;
  /** Redacted before/after: the owner only (phase 9 Q14). */
  before?: unknown;
  after?: unknown;
}

export interface AuditFilter {
  action?: string; // a prefix, e.g. "payroll" or "payroll.lock"
  entityType?: string;
  entityId?: string;
  actorId?: string;
  from?: string; // Cairo dates
  to?: string;
  page?: number;
}

export const AUDIT_PAGE = 50;

/** Audit rows newest first with filters (Cairo day range); payloads only for the owner. */
export async function listAudit(
  ctx: Ctx,
  f: AuditFilter & { take?: number } = {},
): Promise<{ rows: AuditRow[]; total: number }> {
  assertCan(ctx, "audit.view");
  const where: Prisma.AuditLogWhereInput = {
    ...(f.action ? { action: { startsWith: f.action } } : {}),
    ...(f.entityType ? { entityType: f.entityType } : {}),
    ...(f.entityId ? { entityId: f.entityId } : {}),
    ...(f.actorId ? { actorId: f.actorId } : {}),
    ...(f.from || f.to
      ? {
          at: {
            ...(f.from ? { gte: cairoTimeToUtc(f.from, "00:00") } : {}),
            ...(f.to ? { lt: cairoTimeToUtc(addDays(f.to, 1), "00:00") } : {}),
          },
        }
      : {}),
  };
  const take = Math.min(f.take ?? AUDIT_PAGE, 500);
  const page = Math.max(1, f.page ?? 1);
  const owner = ctx.role === "OWNER";
  const [rows, total] = await Promise.all([
    db.auditLog.findMany({
      where,
      orderBy: { at: "desc" },
      skip: (page - 1) * take,
      take,
      select: {
        id: true,
        at: true,
        action: true,
        actorId: true,
        entityType: true,
        entityId: true,
        ...(owner ? { before: true, after: true, ip: true } : {}),
      },
    }),
    db.auditLog.count({ where }),
  ]);
  const userIds = [...new Set(rows.map((r) => r.actorId))].filter((x): x is string => !!x);
  const [users, records] = await Promise.all([
    db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }),
    describeRecords(rows),
  ]);
  const byId = new Map(users.map((u) => [u.id, u]));
  return {
    total,
    rows: rows.map((r) => {
      const record = records.get(`${r.entityType}:${r.entityId}`);
      const secret = r as { before?: unknown; after?: unknown; ip?: string | null };
      return {
        id: r.id,
        at: r.at.toISOString(),
        action: r.action,
        actorName: r.actorId ? (byId.get(r.actorId)?.name ?? null) : null,
        entityType: r.entityType,
        entityId: r.entityId,
        entityLabel: record?.label ?? null,
        href: record?.href ?? null,
        ...(owner ? { before: secret.before, after: secret.after, ip: secret.ip ?? null } : {}),
      };
    }),
  };
}

/** Values for the filter pickers: action groups, entity types, actors seen in the log. */
export async function auditFacets(ctx: Ctx) {
  assertCan(ctx, "audit.view");
  const [actions, entities, actors] = await Promise.all([
    db.$queryRaw<{ g: string }[]>`SELECT DISTINCT split_part("action", '.', 1) AS g FROM "AuditLog" ORDER BY 1`,
    db.$queryRaw<{ e: string }[]>`SELECT DISTINCT "entityType" AS e FROM "AuditLog" ORDER BY 1`,
    db.$queryRaw<{ id: string; name: string }[]>`
      SELECT u."id", u."name" FROM "user" u WHERE u."id" IN (SELECT DISTINCT "actorId" FROM "AuditLog" WHERE "actorId" IS NOT NULL)
      ORDER BY u."name"`,
  ]);
  return { actions: actions.map((a) => a.g), entities: entities.map((e) => e.e), actors };
}
