/**
 * Project cash position (docs/modules/09 "Project cash position"; Q7): collected = Σ allocations of live payments to
 * the project's invoices; spent = Σ ProjectCostEntry; position = collected − spent.
 */
import "server-only";
import { db } from "@/lib/db";
import { cashPosition, D, sum } from "@/lib/money";
import { BUSINESS_TZ, todayCairo } from "@/lib/time";

export async function projectPosition(projectId: string) {
  const [col] = await db.$queryRaw<{ v: string | null }[]>`
    SELECT COALESCE(sum(a."amount"), 0)::text AS v
    FROM "PaymentAllocation" a
    JOIN "ClientPayment" p ON p."id" = a."paymentId" AND p."voidedAt" IS NULL
    JOIN "Invoice" i ON i."id" = a."invoiceId"
    WHERE i."projectId" = ${projectId}`;
  const spent = await db.projectCostEntry.aggregate({ where: { projectId }, _sum: { amount: true } });
  const collected = D(col?.v ?? "0");
  const s = D(spent._sum.amount?.toString() ?? "0");
  return { collected, spent: s, position: cashPosition(collected, s) };
}

/** Every active project's position in one pass (finance tab, dashboards). */
export async function allPositions() {
  const rows = await db.$queryRaw<
    {
      id: string;
      code: string;
      name: string;
      status: string;
      collected: string;
      spent: string;
      locked: boolean;
      suggestions: number;
    }[]
  >`
    SELECT p."id", p."code", p."name", p."status"::text AS status,
      COALESCE((SELECT sum(a."amount") FROM "PaymentAllocation" a
                JOIN "ClientPayment" cp ON cp."id" = a."paymentId" AND cp."voidedAt" IS NULL
                JOIN "Invoice" i ON i."id" = a."invoiceId" WHERE i."projectId" = p."id"), 0)::text AS collected,
      COALESCE((SELECT sum(c."amount") FROM "ProjectCostEntry" c WHERE c."projectId" = p."id"), 0)::text AS spent,
      EXISTS (SELECT 1 FROM "PortalLock" l WHERE l."projectId" = p."id" AND l."releasedAt" IS NULL) AS locked,
      (SELECT count(*)::int FROM "LockSuggestion" s WHERE s."projectId" = p."id" AND s."status" = 'OPEN') AS suggestions
    FROM "Project" p
    WHERE p."status" IN ('ACTIVE', 'ON_HOLD', 'HANDED_OVER')
    ORDER BY p."code"`;
  return rows.map((r) => ({ ...r, position: cashPosition(r.collected, r.spent).toFixed(2) }));
}

export interface PositionPoint {
  /** YYYY-MM (Cairo). */
  month: string;
  /** Money in and money out during the month, as 2-dp strings. */
  collected: string;
  spent: string;
  /** Everything collected minus everything spent up to the end of the month. */
  position: string;
}

/**
 * The cash position month by month, ending with the current Cairo month: one project, or the whole company when no
 * id is given (finance tab, positions page, accountant board). The caller checks the permission.
 */
export async function positionTrend(projectId?: string, months = 12, now = new Date()): Promise<PositionPoint[]> {
  const rows = await db.$queryRaw<{ month: string; collected: string; spent: string }[]>`
    SELECT "month", sum("collected")::text AS collected, sum("spent")::text AS spent FROM (
      SELECT to_char(p."receivedAt" AT TIME ZONE ${BUSINESS_TZ}, 'YYYY-MM') AS "month", a."amount" AS "collected", 0 AS "spent"
      FROM "PaymentAllocation" a
      JOIN "ClientPayment" p ON p."id" = a."paymentId" AND p."voidedAt" IS NULL
      JOIN "Invoice" i ON i."id" = a."invoiceId"
      WHERE i."projectId" IS NOT NULL AND (${projectId ?? null}::text IS NULL OR i."projectId" = ${projectId ?? null})
      UNION ALL
      SELECT to_char(c."occurredAt" AT TIME ZONE ${BUSINESS_TZ}, 'YYYY-MM'), 0, c."amount"
      FROM "ProjectCostEntry" c
      WHERE ${projectId ?? null}::text IS NULL OR c."projectId" = ${projectId ?? null}
    ) x GROUP BY "month" ORDER BY "month"`;
  const current = todayCairo(now).slice(0, 7);
  const [y, m] = current.split("-").map(Number) as [number, number];
  const list = Array.from({ length: months }, (_, k) =>
    new Date(Date.UTC(y, m - months + k, 1)).toISOString().slice(0, 7),
  );
  // anything dated after this month belongs to its point, so the last point equals today's position
  const inMonth = (month: string) => rows.filter((r) => (r.month > current ? current : r.month) === month);
  const before = rows.filter((r) => r.month < list[0]!);
  let collected = sum(before.map((r) => r.collected));
  let spent = sum(before.map((r) => r.spent));
  return list.map((month) => {
    const c = sum(inMonth(month).map((r) => r.collected));
    const s = sum(inMonth(month).map((r) => r.spent));
    collected = collected.plus(c);
    spent = spent.plus(s);
    return { month, collected: c.toFixed(2), spent: s.toFixed(2), position: cashPosition(collected, spent).toFixed(2) };
  });
}
