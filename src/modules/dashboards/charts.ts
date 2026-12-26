/**
 * The owner's charts: estimates sent and accepted per Cairo month, plan against actual per site, the sales pipeline.
 * The caller checks the permission.
 */
import "server-only";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { D, planPercent, planProgress, round2, sum } from "@/lib/money";
import { addDays, cairoTimeToUtc, todayCairo } from "@/lib/time";
import { pipelineStats } from "@/modules/crm/repo";
import { STAGES, type Stage } from "@/modules/crm/stage";
import { netReceived } from "@/modules/inventory/ledger";

/** Per month: estimates sent and accepted, each counted once in its month with its newest version's total. */
export async function estimatesByMonth(months: string[]) {
  const start = cairoTimeToUtc(`${months[0]}-01`, "00:00");
  const rows = await db.$queryRaw<{ kind: string; m: string; n: number; v: string }[]>`
    SELECT kind, m, count(*)::int AS n, sum("grandTotal")::text AS v FROM (
      SELECT DISTINCT ON (x.kind, x."estimateId", x.m) x.kind, x.m, x."grandTotal"
      FROM (
        SELECT 'sent' AS kind, v."estimateId", v."versionNo", v."grandTotal",
               to_char(v."sentAt" AT TIME ZONE 'Africa/Cairo', 'YYYY-MM') AS m
        FROM "EstimateVersion" v WHERE v."sentAt" >= ${start}
        UNION ALL
        SELECT 'accepted', v."estimateId", v."versionNo", v."grandTotal",
               to_char(v."acceptedAt" AT TIME ZONE 'Africa/Cairo', 'YYYY-MM')
        FROM "EstimateVersion" v WHERE v."acceptedAt" >= ${start}
      ) x
      JOIN "Estimate" e ON e."id" = x."estimateId" AND e."kind" = 'ESTIMATE'
      ORDER BY x.kind, x."estimateId", x.m, x."versionNo" DESC
    ) y GROUP BY kind, m`;
  const pick = (kind: string, m: string) => rows.find((r) => r.kind === kind && r.m === m);
  return months.map((month) => ({
    month,
    sent: pick("sent", month)?.n ?? 0,
    sentValue: round2(pick("sent", month)?.v ?? "0").toFixed(2),
    accepted: pick("accepted", month)?.n ?? 0,
    acceptedValue: round2(pick("accepted", month)?.v ?? "0").toFixed(2),
  }));
}

export interface SiteStock {
  projectId: string;
  name: string;
  /** Materials received beyond the estimate and its change orders (the store's "over plan" filter). */
  overCount: number;
  /** What was agreed (estimate and change orders) and what arrived, both at the plan's unit cost; materials without a cost are left out. */
  plannedValue: string;
  actualValue: string;
  percent: string | null;
  /** The material furthest over its plan, when one is over. */
  worst: { name: string; percent: string | null } | null;
}

/** Plan vs actual on every running site, over-plan first. Same "over" rule as `inventory/repo.storeRows`. */
export async function stockBySite(): Promise<SiteStock[]> {
  const running = { status: { in: ["ACTIVE" as const, "ON_HOLD" as const] } };
  const [projects, plans, balances, approved] = await Promise.all([
    db.project.findMany({ where: running, select: { id: true, name: true } }),
    db.stockPlan.findMany({
      where: { project: running },
      select: {
        id: true,
        projectId: true,
        materialId: true,
        plannedQty: true,
        revisedQty: true,
        plannedUnitCost: true,
        material: { select: { nameAr: true } },
      },
    }),
    db.stockBalance.findMany({
      where: { store: { project: running } },
      include: { store: { select: { projectId: true } }, material: { select: { nameAr: true } } },
    }),
    db.stockPlanRevision.groupBy({
      by: ["planId"],
      where: { source: "VARIANCE", plan: { project: running } },
      _sum: { delta: true },
    }),
  ]);
  const approvedBy = new Map(approved.map((r) => [r.planId, r._sum.delta]));
  const key = (projectId: string, materialId: string) => `${projectId}:${materialId}`;
  const planBy = new Map(plans.map((p) => [key(p.projectId, p.materialId), p]));
  const balanceBy = new Map(balances.map((b) => [key(b.store.projectId!, b.materialId), b]));

  return projects
    .flatMap((project): SiteStock[] => {
      const keys = new Set([...planBy.keys(), ...balanceBy.keys()].filter((k) => k.startsWith(`${project.id}:`)));
      if (keys.size === 0) return [];
      const planned = [];
      const actual = [];
      const over: { name: string; percent: string | null; rank: number }[] = [];
      for (const k of keys) {
        const p = planBy.get(k);
        const b = balanceBy.get(k);
        const received = b ? netReceived(b) : D("0");
        // an approved over-plan quantity is still over the estimate (see storeRows)
        let agreed = D("0");
        if (p) {
          const net = D(p.revisedQty).minus(D(approvedBy.get(p.id) ?? "0"));
          agreed = net.isNegative() ? D("0") : net;
          if (p.plannedUnitCost) {
            // against what was agreed, so an approved over-plan quantity still shows past 100 %
            planned.push(round2(agreed.times(D(p.plannedUnitCost))));
            actual.push(round2(D(received).times(D(p.plannedUnitCost))));
          }
        }
        const isOver = p ? planProgress({ revisedQty: agreed, netReceived: received }).variance.gt(0) : received.gt(0);
        if (isOver) {
          const pct = planPercent(received, agreed);
          over.push({
            name: (p?.material ?? b!.material).nameAr,
            percent: pct?.toFixed(1) ?? null,
            // nothing planned at all ranks first
            rank: pct ? pct.toNumber() : Number.MAX_SAFE_INTEGER,
          });
        }
      }
      const plannedValue = round2(sum(planned));
      const actualValue = round2(sum(actual));
      const worst = over.sort((a, b) => b.rank - a.rank)[0];
      return [
        {
          projectId: project.id,
          name: project.name,
          overCount: over.length,
          plannedValue: plannedValue.toFixed(2),
          actualValue: actualValue.toFixed(2),
          percent: planPercent(actualValue, plannedValue)?.toFixed(1) ?? null,
          worst: worst ? { name: worst.name, percent: worst.percent } : null,
        },
      ];
    })
    .sort(
      (a, b) =>
        b.overCount - a.overCount ||
        Number(b.percent ?? 0) - Number(a.percent ?? 0) ||
        a.name.localeCompare(b.name, "ar"),
    );
}

/** Clients per stage now, who entered each stage this month and last, and this month's conversion to the next. */
export async function pipelineCard(ctx: Ctx) {
  const stats = await pipelineStats(ctx, { months: 2 });
  const today = todayCairo();
  const current = today.slice(0, 7);
  // the day before the 1st is in the previous month
  const previous = addDays(`${current}-01`, -1).slice(0, 7);
  const entered = (month: string, stage: Stage) => {
    const m = stats.months.find((x) => x.month === month);
    return !m ? 0 : stage === "LOST" ? m.lost : (m.entered[stage] ?? 0);
  };
  return {
    stages: STAGES.map((stage) => ({
      stage,
      now: stats.current[stage],
      thisMonth: entered(current, stage),
      lastMonth: entered(previous, stage),
      /** % of those who entered this stage this month that reached the next; null when none entered. */
      conversion: stats.months.find((x) => x.month === current)?.conversion[stage] ?? null,
    })),
  };
}
