/**
 * The work that waits for a person, one row per kind, and the accountant's credits list.
 * Every count uses the filter of the list its link opens (`__tests__/boards.int.test.ts` compares them all).
 */
import "server-only";
import { can, LIST, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { round2, sum } from "@/lib/money";
import { cairoTimeToUtc, todayCairo, workDateOf } from "@/lib/time";
import { inboxCounts, otherCounts } from "@/modules/approvals/repo";
import { PAYROLL_FROZEN } from "@/modules/payroll/frozen";

export type WaitingKey =
  | "estimates"
  | "variances"
  | "purchases"
  | "reports"
  | "photos"
  | "custody"
  | "changeOrders"
  | "devices"
  | "exceptions"
  | "overtime"
  | "visits";

export interface WaitingRow {
  key: WaitingKey;
  count: number;
  href: string;
}

/** As `reports/repo.reviewQueue`: not reviewed yet, however old; a missing day inside an approved payroll is closed. */
async function reportsToReview() {
  const frozen = await db.payrollRun.findMany({
    where: { status: { in: [...PAYROLL_FROZEN] } },
    select: { periodFrom: true, periodTo: true },
  });
  return db.dailyReport.count({
    where: {
      OR: [
        { status: { in: ["SUBMITTED", "INCOMPLETE"] } },
        {
          status: "MISSING",
          NOT: frozen.map((p) => ({ workDate: { gte: p.periodFrom, lte: p.periodTo } })),
        },
      ],
    },
  });
}

/** Only the kinds this person acts on; the ones with nothing waiting are left out. */
export async function waitingWork(ctx: Ctx): Promise<WaitingRow[]> {
  const none = Promise.resolve(0);
  const [approvals, others, reports, custody, exceptions, overtime, visits] = await Promise.all([
    inboxCounts(ctx),
    otherCounts(ctx),
    can(ctx, "report.review", LIST) ? reportsToReview() : none,
    can(ctx, "custody.view") ? db.custodyTransaction.count({ where: { status: "PENDING" } }) : none,
    can(ctx, "attendance.reviewExceptions") ? db.attendanceException.count({ where: { status: "OPEN" } }) : none,
    can(ctx, "overtime.approve") ? db.overtimeRequest.count({ where: { status: "PENDING" } }) : none,
    // a visit whose day has passed and nobody closed (the "not closed" list on /visits)
    can(ctx, "client.manage")
      ? db.siteVisit.count({
          where: { status: "SCHEDULED", scheduledAt: { lt: cairoTimeToUtc(todayCairo(), "00:00") } },
        })
      : none,
  ]);
  const rows: [WaitingKey, number, string][] = [
    ["estimates", approvals.ESTIMATE_VERSION ?? 0, "/approvals?type=ESTIMATE_VERSION"],
    ["variances", approvals.STOCK_VARIANCE ?? 0, "/approvals?type=STOCK_VARIANCE"],
    ["purchases", approvals.PURCHASE_REQUEST ?? 0, "/approvals?type=PURCHASE_REQUEST"],
    ["reports", reports, "/reports?all=1"],
    ["photos", others.MEDIA_PUBLISH ?? 0, "/approvals?type=MEDIA_PUBLISH"],
    ["custody", custody, "/custody"],
    ["changeOrders", others.CHANGE_ORDER ?? 0, "/approvals?type=CHANGE_ORDER"],
    ["devices", others.DEVICE ?? 0, "/approvals?type=DEVICE"],
    ["exceptions", exceptions, "/attendance/exceptions"],
    ["overtime", overtime, "/payroll/overtime"],
    ["visits", visits, "/visits"],
  ];
  return rows.filter(([, count]) => count > 0).map(([key, count, href]) => ({ key, count, href }));
}

/** Money received and not put on an invoice yet (the "credit" column of /finance/payments), oldest first. */
export async function creditsWithoutInvoice() {
  const rows = await db.$queryRaw<{ id: string; client: string; credit: string; receivedAt: Date }[]>`
    SELECT p."id", c."name" AS client, (p."amount" - COALESCE(sum(a."amount"), 0))::text AS credit, p."receivedAt"
    FROM "ClientPayment" p
    JOIN "Client" c ON c."id" = p."clientId"
    LEFT JOIN "PaymentAllocation" a ON a."paymentId" = p."id"
    WHERE p."voidedAt" IS NULL
    GROUP BY p."id", c."name"
    HAVING p."amount" > COALESCE(sum(a."amount"), 0)
    ORDER BY p."receivedAt", p."id"`;
  return {
    total: round2(sum(rows.map((r) => r.credit))).toFixed(2),
    rows: rows.map((r) => ({
      id: r.id,
      client: r.client,
      credit: round2(r.credit).toFixed(2),
      receivedAt: workDateOf(r.receivedAt),
    })),
  };
}
