/**
 * Project cash position (docs/modules/09 "Project cash position"; Q7): collected = Σ allocations of live payments to
 * the project's invoices; spent = Σ ProjectCostEntry; position = collected − spent.
 */
import "server-only";
import { db } from "@/lib/db";
import { cashPosition, D } from "@/lib/money";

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
