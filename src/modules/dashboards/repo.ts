/**
 * Role dashboards (docs/modules/11 "Dashboards"; defaults docs/plans/phase-9.md). Exception-first: every card
 * says what needs a look. Money: SQL sums of numeric columns, then money.ts (never JS floats); months are Cairo
 * calendar months (dates are Cairo dates already; timestamps are bounded by cairoTimeToUtc and grouped with
 * AT TIME ZONE 'Africa/Cairo').
 * Each block checks the permission of its own source, never the role name.
 */
import "server-only";
import { assertCan, can, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { inboxCounts } from "@/modules/approvals/repo";
import { D, invoiceOpenAmount, positionBelowTolerance, round2, sum } from "@/lib/money";
import { getSetting } from "@/modules/settings/service";
import { addDays, asDbDate, cairoTimeToUtc, dateOnly, todayCairo } from "@/lib/time";

const money = (v: string | null | undefined) => round2(v ?? "0").toFixed(2);

/** The last n Cairo months as "yyyy-mm", oldest first (the current month last). */
export function lastMonths(n: number, today = todayCairo()) {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  return Array.from({ length: n }, (_, k) => {
    const d = new Date(Date.UTC(y, m - 1 - (n - 1 - k), 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}

async function collectedSpentByMonth(months: string[]) {
  // receivedAt and occurredAt are timestamps: months start at Cairo midnight (EET/EEST), grouped in Cairo time
  const start = cairoTimeToUtc(`${months[0]}-01`, "00:00");
  const [col, spent] = await Promise.all([
    db.$queryRaw<{ m: string; v: string }[]>`
      SELECT to_char(p."receivedAt" AT TIME ZONE 'Africa/Cairo', 'YYYY-MM') AS m, COALESCE(sum(a."amount"), 0)::text AS v
      FROM "PaymentAllocation" a
      JOIN "ClientPayment" p ON p."id" = a."paymentId" AND p."voidedAt" IS NULL
      JOIN "Invoice" i ON i."id" = a."invoiceId" AND i."projectId" IS NOT NULL
      WHERE p."receivedAt" >= ${start}
      GROUP BY 1`,
    db.$queryRaw<{ m: string; v: string }[]>`
      SELECT to_char(c."occurredAt" AT TIME ZONE 'Africa/Cairo', 'YYYY-MM') AS m, COALESCE(sum(c."amount"), 0)::text AS v
      FROM "ProjectCostEntry" c
      WHERE c."occurredAt" >= ${start}
      GROUP BY 1`,
  ]);
  return months.map((m) => ({
    month: m,
    collected: money(col.find((x) => x.m === m)?.v),
    spent: money(spent.find((x) => x.m === m)?.v),
  }));
}

/**
 * Projects that need a look, with every reason that applies (negative, overdue, variance, silent, late, locked).
 * "Negative" uses the lock engine's tolerance (finance.lock.negativeTolerance); handed-over projects count for the
 * money reasons; "silent" is today's open SILENT_SITE exception (raised at 07:35, working days only).
 */
async function projectsAtRisk(limit = 12) {
  const today = todayCairo();
  const tolerance = String(await getSetting(db, "finance.lock.negativeTolerance"));
  const rows = await db.$queryRaw<
    {
      id: string;
      code: string;
      name: string;
      status: string;
      collected: string;
      spent: string;
      overdue: number;
      variances: number;
      silent: boolean;
      late: boolean;
      locked: boolean;
    }[]
  >`
    SELECT p."id", p."code", p."name", p."status"::text AS status,
      COALESCE((SELECT sum(a."amount") FROM "PaymentAllocation" a
                JOIN "ClientPayment" cp ON cp."id" = a."paymentId" AND cp."voidedAt" IS NULL
                JOIN "Invoice" i ON i."id" = a."invoiceId" WHERE i."projectId" = p."id"), 0)::text AS collected,
      COALESCE((SELECT sum(c."amount") FROM "ProjectCostEntry" c WHERE c."projectId" = p."id"), 0)::text AS spent,
      (SELECT count(*)::int FROM "Invoice" i WHERE i."projectId" = p."id"
         AND i."status" IN ('ISSUED', 'PARTIALLY_PAID') AND i."dueDate" < ${asDbDate(today)}) AS overdue,
      (SELECT count(*)::int FROM "VarianceRequest" v JOIN "StockMovement" m ON m."id" = v."movementId"
         JOIN "Store" s ON s."id" = m."storeId" WHERE s."projectId" = p."id" AND v."status" = 'PENDING') AS variances,
      EXISTS (SELECT 1 FROM "AttendanceException" e WHERE e."projectId" = p."id" AND e."kind" = 'SILENT_SITE'
         AND e."status" = 'OPEN' AND e."workDate" = ${asDbDate(today)}) AS silent,
      (p."plannedEndDate" IS NOT NULL AND p."plannedEndDate" < ${asDbDate(today)} AND p."handedOverAt" IS NULL) AS late,
      EXISTS (SELECT 1 FROM "PortalLock" l WHERE l."projectId" = p."id" AND l."releasedAt" IS NULL) AS locked
    FROM "Project" p
    WHERE p."status" IN ('ACTIVE', 'ON_HOLD', 'HANDED_OVER')
    ORDER BY p."code"`;
  return rows
    .map((r) => {
      const position = round2(D(r.collected).minus(D(r.spent)));
      const reasons: string[] = [];
      if (positionBelowTolerance(position, tolerance)) reasons.push("NEGATIVE_POSITION");
      if (r.overdue) reasons.push("OVERDUE_INVOICE");
      if (r.variances) reasons.push("VARIANCE");
      if (r.silent) reasons.push("SILENT_SITE");
      if (r.late) reasons.push("BEHIND_SCHEDULE");
      if (r.locked) reasons.push("PORTAL_LOCKED");
      return { id: r.id, code: r.code, name: r.name, position: position.toFixed(2), reasons, overdue: r.overdue };
    })
    .filter((r) => r.reasons.length)
    .sort((a, b) => b.reasons.length - a.reasons.length || a.code.localeCompare(b.code))
    .slice(0, limit);
}

/** Owner: KPI strip, the cash position hero, projects at risk, 12 months collected vs spent, decisions waiting. */
export async function ownerBoard(ctx: Ctx) {
  assertCan(ctx, "dashboard.owner");
  assertCan(ctx, "finance.view");
  const today = todayCairo();
  const months = lastMonths(12, today);
  const thisMonth = months.at(-1)!;
  const [series, totals, receivables, pipeline, exceptionsToday, activeProjects, risk, decisions] = await Promise.all([
    collectedSpentByMonth(months),
    db.$queryRaw<{ collected: string; spent: string }[]>`
      SELECT
        COALESCE((SELECT sum(a."amount") FROM "PaymentAllocation" a
                  JOIN "ClientPayment" p ON p."id" = a."paymentId" AND p."voidedAt" IS NULL
                  JOIN "Invoice" i ON i."id" = a."invoiceId" AND i."projectId" IS NOT NULL), 0)::text AS collected,
        COALESCE((SELECT sum(c."amount") FROM "ProjectCostEntry" c), 0)::text AS spent`,
    db.invoice.findMany({
      where: { status: { in: ["ISSUED", "PARTIALLY_PAID"] } },
      select: { total: true, paidAmount: true },
    }),
    can(ctx, "estimate.view")
      ? db.estimateVersion.aggregate({ where: { status: "SENT" }, _sum: { grandTotal: true }, _count: true })
      : Promise.resolve(null),
    can(ctx, "attendance.reviewExceptions")
      ? db.attendanceException.count({ where: { status: "OPEN", workDate: asDbDate(today) } })
      : Promise.resolve(null),
    db.project.count({ where: { status: "ACTIVE" } }),
    projectsAtRisk(),
    needsDecision(ctx),
  ]);
  const cur = series.at(-1)!;
  const prev = series.at(-2)!;
  const t = totals[0]!;
  return {
    month: thisMonth,
    kpis: {
      activeProjects,
      collectedThisMonth: cur.collected,
      spentThisMonth: cur.spent,
      receivables: round2(
        sum(receivables.map((i) => invoiceOpenAmount(i.total.toString(), i.paidAmount.toString()))),
      ).toFixed(2),
      pipeline: pipeline ? money(pipeline._sum.grandTotal?.toString()) : null,
      pipelineCount: pipeline?._count ?? null,
      exceptionsToday,
    },
    hero: {
      position: round2(D(t.collected).minus(D(t.spent))).toFixed(2),
      monthDelta: round2(D(cur.collected).minus(D(cur.spent))).toFixed(2),
      prevDelta: round2(D(prev.collected).minus(D(prev.spent))).toFixed(2),
    },
    series,
    risk,
    decisions,
  };
}

/** What waits for this person's decision (owner: payroll approval, approvals at an owner step, big variances). */
async function needsDecision(ctx: Ctx) {
  const [payroll, approvals, variances] = await Promise.all([
    can(ctx, "payroll.approveOwner")
      ? db.payrollRun.findMany({
          where: { status: "MANAGER_REVIEWED" },
          select: { id: true, periodYear: true, periodMonth: true, totalNet: true },
        })
      : Promise.resolve([]),
    approvalCounts(ctx),
    can(ctx, "stock.approveVariance")
      ? db.varianceRequest.findMany({
          where: { status: "PENDING" },
          orderBy: [{ overCost: { sort: "desc", nulls: "last" } }, { createdAt: "asc" }],
          take: 5,
          select: {
            id: true,
            overCost: true,
            movement: {
              select: {
                material: { select: { nameAr: true } },
                store: { select: { project: { select: { id: true, name: true } } } },
              },
            },
          },
        })
      : Promise.resolve([]),
  ]);
  return {
    payroll: payroll.map((r) => ({ id: r.id, month: `${r.periodMonth}/${r.periodYear}`, net: r.totalNet.toFixed(2) })),
    approvals,
    variances: variances.map((v) => ({
      id: v.id,
      overCost: v.overCost ? v.overCost.toFixed(2) : null,
      material: v.movement.material.nameAr,
      project: v.movement.store.project ?? null,
    })),
  };
}

/** Pending approval requests at this user's step, per type (the approvals module counts them in SQL). */
export async function approvalCounts(ctx: Ctx): Promise<Record<string, number>> {
  return (await inboxCounts(ctx)) as Record<string, number>;
}

/** Manager: the unified inbox counts, today's sites, overdue follow-ups. */
export async function managerBoard(ctx: Ctx) {
  assertCan(ctx, "dashboard.manager");
  const today = todayCairo();
  const [approvals, reports, exceptions, custody, overtime, sessions, morning, active] = await Promise.all([
    approvalCounts(ctx),
    can(ctx, "report.review")
      ? db.dailyReport.count({ where: { status: { in: ["SUBMITTED", "INCOMPLETE"] } } })
      : Promise.resolve(null),
    can(ctx, "attendance.reviewExceptions")
      ? db.attendanceException.count({ where: { status: "OPEN" } })
      : Promise.resolve(null),
    can(ctx, "custody.view")
      ? db.custodyTransaction.count({ where: { status: "PENDING", type: "SPEND" } })
      : Promise.resolve(null),
    can(ctx, "overtime.approve") ? db.overtimeRequest.count({ where: { status: "PENDING" } }) : Promise.resolve(null),
    can(ctx, "attendance.view")
      ? db.attendanceSession.findMany({
          where: { workDate: asDbDate(today) },
          select: { userId: true, checkOutAt: true, projectId: true, pings: { select: { status: true } } },
        })
      : Promise.resolve([]),
    can(ctx, "attendance.view")
      ? db.morningStatus.findMany({ where: { workDate: asDbDate(today) }, select: { projectId: true, status: true } })
      : Promise.resolve([]),
    db.project.findMany({
      where: { status: "ACTIVE" },
      select: { id: true, code: true, name: true },
      orderBy: { code: "asc" },
    }),
  ]);
  const morningBy = new Map(morning.map((m) => [m.projectId, m.status]));
  return {
    inbox: { approvals, reports, exceptions, custody, overtime },
    today: {
      checkedIn: new Set(sessions.map((s) => s.userId)).size,
      onSite: sessions.filter((s) => !s.checkOutAt).length,
      pingsMissed: sessions.reduce(
        (n, s) => n + s.pings.filter((p) => p.status === "MISSED" || p.status === "FAILED").length,
        0,
      ),
      sites: active.map((p) => ({ ...p, morning: morningBy.get(p.id) ?? null })),
    },
  };
}

/** Accountant: what is due this week, overdue, lock suggestions, custody to review, contractor payments, payroll. */
export async function accountantBoard(ctx: Ctx) {
  assertCan(ctx, "dashboard.accounts");
  assertCan(ctx, "finance.view");
  const today = todayCairo();
  const week = addDays(today, 6); // today + the next 6 days
  const dueWhere = {
    status: { in: ["ISSUED" as const, "PARTIALLY_PAID" as const] },
    dueDate: { gte: asDbDate(today), lte: asDbDate(week) },
  };
  const monthStart = `${today.slice(0, 7)}-01`;
  const [due, dueAll, overdue, suggestions, custody, contractors, run] = await Promise.all([
    db.invoice.findMany({
      where: dueWhere,
      orderBy: { dueDate: "asc" },
      take: 10,
      select: {
        id: true,
        number: true,
        dueDate: true,
        total: true,
        paidAmount: true,
        project: { select: { name: true } },
        client: { select: { name: true } },
      },
    }),
    // the total covers every invoice due this week, not only the 10 listed
    db.invoice.findMany({ where: dueWhere, select: { total: true, paidAmount: true } }),
    db.invoice.findMany({
      where: { status: { in: ["ISSUED", "PARTIALLY_PAID"] }, dueDate: { lt: asDbDate(today) } },
      select: { total: true, paidAmount: true },
    }),
    db.lockSuggestion.count({ where: { status: "OPEN" } }),
    can(ctx, "custody.view")
      ? db.custodyTransaction.findMany({ where: { status: "PENDING", type: "SPEND" }, select: { amount: true } })
      : Promise.resolve([]),
    db.contractorPayment.aggregate({
      where: { voidedAt: null, paidAt: { gte: cairoTimeToUtc(monthStart, "00:00") } },
      _sum: { amount: true },
      _count: true,
    }),
    can(ctx, "payroll.view")
      ? db.payrollRun.findFirst({
          orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
          select: {
            id: true,
            status: true,
            periodYear: true,
            periodMonth: true,
            disputeWindowEndsAt: true,
            payoutDate: true,
          },
        })
      : Promise.resolve(null),
  ]);
  return {
    due: due.map((i) => ({
      id: i.id,
      number: i.number,
      dueDate: i.dueDate ? dateOnly(i.dueDate) : null,
      open: invoiceOpenAmount(i.total.toString(), i.paidAmount.toString()).toFixed(2),
      project: i.project?.name ?? null,
      client: i.client.name,
    })),
    dueCount: dueAll.length,
    dueTotal: round2(
      sum(dueAll.map((i) => invoiceOpenAmount(i.total.toString(), i.paidAmount.toString()))),
    ).toFixed(2),
    overdue: {
      count: overdue.length,
      open: round2(sum(overdue.map((i) => invoiceOpenAmount(i.total.toString(), i.paidAmount.toString())))).toFixed(2),
    },
    suggestions,
    custody: { count: custody.length, amount: round2(sum(custody.map((c) => c.amount.toString()))).toFixed(2) },
    contractors: { count: contractors._count, amount: money(contractors._sum.amount?.toString()) },
    payroll: run
      ? {
          id: run.id,
          status: run.status,
          month: `${run.periodMonth}/${run.periodYear}`,
          windowEndsAt: run.disputeWindowEndsAt?.toISOString() ?? null,
          payoutDate: run.payoutDate ? dateOnly(run.payoutDate) : null,
        }
      : null,
  };
}
