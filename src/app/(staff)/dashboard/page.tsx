import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CollectedSpentChart } from "@/components/trust/charts/collected-spent";
import { EstimatesSentChart } from "@/components/trust/charts/estimates-sent";
import { PositionTrendChart } from "@/components/trust/charts/position-trend";
import { StockBySiteChart } from "@/components/trust/charts/stock-by-site";
import { HeroKpiCard, KpiCard } from "@/components/trust/kpi-card";
import { MoneyText } from "@/components/trust/money-text";
import { PageHeader } from "@/components/trust/page-header";
import { StatusChip } from "@/components/trust/status-chip";
import { SumList, SumRow } from "@/components/trust/sum-list";
import { Card } from "@/components/ui/skeleton";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { isNegativeMoney } from "@/lib/money";
import { overdueNextActions } from "@/modules/crm/repo";
import { AccountantSection } from "@/modules/dashboards/components/accountant-board";
import { LinkRow } from "@/modules/dashboards/components/link-row";
import { MorningChip } from "@/modules/dashboards/components/morning-chip";
import { PipelineCard } from "@/modules/dashboards/components/pipeline-card";
import { accountantBoard, managerBoard, ownerBoard } from "@/modules/dashboards/repo";

export const generateMetadata = titleFrom("nav", "dashboard");

const RISK_TONE: Record<string, "danger" | "warning" | "neutral" | "gold"> = {
  NEGATIVE_POSITION: "danger",
  OVERDUE_INVOICE: "danger",
  VARIANCE: "warning",
  SILENT_SITE: "warning",
  BEHIND_SCHEDULE: "warning",
  PORTAL_LOCKED: "gold",
};

/** One page per role, exception-first: the owner sees everything; the manager the inbox and sites; the accountant money. */
export default async function DashboardPage() {
  const ctx = await requirePermission("dashboard.view");
  const t = await getTranslations("dashboard");
  // each board by its own permission (the owner has all three: phase 9 Q6), never by role name
  const [o, m, a, overdue] = await Promise.all([
    can(ctx, "dashboard.owner") && can(ctx, "finance.view") ? ownerBoard(ctx) : Promise.resolve(null),
    can(ctx, "dashboard.manager") ? managerBoard(ctx) : Promise.resolve(null),
    can(ctx, "dashboard.accounts") && can(ctx, "finance.view") ? accountantBoard(ctx) : Promise.resolve(null),
    can(ctx, "client.view") ? overdueNextActions(ctx, 6) : Promise.resolve([]),
  ]);
  const nf = new Intl.NumberFormat("en-US");
  const ta = await getTranslations("attendance");

  // the owner's money decisions first, each opening its own screen
  const decisions: { key: string; label: string; href: string; figure?: React.ReactNode }[] = [];
  for (const p of o?.decisions.payroll ?? [])
    decisions.push({
      key: p.id,
      label: t("decisions.payroll", { month: p.month }),
      href: `/payroll/${p.id}`,
      figure: <MoneyText value={p.net} />,
    });
  for (const v of o?.decisions.variances ?? [])
    decisions.push({
      key: v.id,
      label: t("decisions.variance", { material: v.material, project: v.project?.name ?? "" }),
      href: "/approvals?type=STOCK_VARIANCE",
      figure: v.overCost ? <MoneyText value={v.overCost} /> : undefined,
    });
  // then one row per kind of waiting work; kinds with nothing waiting are not listed
  const waiting = (m?.waiting ?? []).map((w) => ({
    key: w.key,
    label: t(`waiting.${w.key}`),
    href: w.href,
    figure: nf.format(w.count),
  }));

  const rows = (list: typeof decisions) => (
    <ul className="-mx-3 mt-2 divide-y divide-ink-100">
      {list.map(({ key, ...q }) => (
        <li key={key}>
          <LinkRow {...q} />
        </li>
      ))}
    </ul>
  );
  const nothing = (text: string) => (
    <p className="mt-3 flex items-center gap-2 text-sm text-ink-500">
      <CircleCheck className="size-4 text-success-600" aria-hidden />
      {text}
    </p>
  );

  const waitingCard = m ? (
    <Card className={o ? "lg:col-span-2" : undefined} data-testid="decision-queue">
      {decisions.length ? (
        <div className="mb-4">
          <h2 className="font-display text-lg text-ink-900">{t("decisions.title")}</h2>
          {rows(decisions)}
        </div>
      ) : null}
      <h2 className="font-display text-lg text-ink-900">{t("waiting.title")}</h2>
      {waiting.length ? rows(waiting) : nothing(t("waiting.empty"))}
    </Card>
  ) : null;

  const todayCard = m ? (
    <Card>
      <h2 className="font-display text-lg text-ink-900">{t("today.title")}</h2>
      <dl className="mt-3 grid grid-cols-3 divide-x divide-ink-200">
        {(
          [
            ["checkedIn", m.today.checkedIn],
            ["onSite", m.today.onSite],
            ["pingsMissed", m.today.pingsMissed],
          ] as const
        ).map(([k, n]) => (
          <div key={k} className="flex flex-col-reverse justify-end gap-0.5 px-3 first:ps-0 last:pe-0">
            <dt className="text-xs leading-5 text-ink-500">{t(`today.${k}`)}</dt>
            <dd className="font-display text-xl text-ink-900 tabular">{nf.format(n)}</dd>
          </div>
        ))}
      </dl>
      {m.today.sites.length ? (
        <ul className="mt-3 divide-y divide-ink-100 border-t border-ink-200 text-sm">
          {m.today.sites.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2 py-2.5">
              <Link href={`/projects/${s.id}`} className="min-w-0 truncate text-ink-900 hover:underline">
                {s.name}
              </Link>
              <MorningChip status={s.morning} />
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  ) : null;

  const followUps = overdue.length ? (
    <Card>
      <h2 className="font-display text-lg text-ink-900">{t("overdueFollowUps")}</h2>
      <ul className="mt-2 divide-y divide-ink-100 text-sm">
        {overdue.map((c) => (
          <li key={c.id} className="py-2.5">
            <Link href={`/clients/${c.id}`} className="font-medium text-ink-900 hover:underline">
              {c.name}
            </Link>
            <span className="block text-danger-600">{c.nextAction}</span>
          </li>
        ))}
      </ul>
    </Card>
  ) : null;

  return (
    <div className="space-y-4 md:space-y-6">
      <PageHeader title={t("welcome", { name: ctx.name ?? "" })} subtitle={t("subtitle")} />

      {o ? (
        <>
          {/* decide first, then the one number the owner opens the app for */}
          <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-3">
            {waitingCard}
            <HeroKpiCard
              label={t("hero.label")}
              value={
                <span className="flex flex-wrap items-center gap-3">
                  <MoneyText value={o.hero.position} tone="inherit" />
                  {isNegativeMoney(o.hero.position) ? (
                    <StatusChip tone="danger" className="font-sans">
                      {t("hero.negative")}
                    </StatusChip>
                  ) : null}
                </span>
              }
              body={
                <>
                  <p>{t("hero.body")}</p>
                  <div aria-hidden className="my-3 text-ink-950/60 dimension-line" />
                  <SumList className="gap-y-1 [&_dt]:text-ink-950">
                    <SumRow label={t("hero.month")}>
                      <MoneyText value={o.hero.monthDelta} tone="inherit" />
                    </SumRow>
                    <SumRow label={t("hero.prev")}>
                      <MoneyText value={o.hero.prevDelta} tone="inherit" />
                    </SumRow>
                  </SumList>
                </>
              }
            />
          </div>

          <div className="phone-pair gap-3 [--pair-min:9.25rem] sm:grid-cols-2 md:gap-4 lg:grid-cols-3 2xl:grid-cols-6">
            <KpiCard
              label={t("kpi.receivables")}
              value={<MoneyText value={o.kpis.receivables} />}
              href="/finance/invoices"
            />
            {o.kpis.pipeline !== null ? (
              <KpiCard
                label={t("kpi.pipeline")}
                value={<MoneyText value={o.kpis.pipeline} />}
                footer={t("kpi.pipelineCount", { n: o.kpis.pipelineCount ?? 0 })}
                href="/estimates?status=SENT"
              />
            ) : null}
            <KpiCard label={t("kpi.collected")} value={<MoneyText value={o.kpis.collectedThisMonth} />} />
            <KpiCard label={t("kpi.spent")} value={<MoneyText value={o.kpis.spentThisMonth} />} />
            <KpiCard
              label={t("kpi.activeProjects")}
              value={nf.format(o.kpis.activeProjects)}
              href="/projects?status=ACTIVE"
            />
            {o.kpis.exceptionsToday !== null ? (
              <KpiCard
                label={t("kpi.exceptions")}
                value={nf.format(o.kpis.exceptionsToday)}
                href="#today-exceptions"
                tone={o.kpis.exceptionsToday > 0 ? "attention" : "default"}
              />
            ) : null}
          </div>

          <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <h2 className="font-display text-lg text-ink-900">{t("risk.title")}</h2>
              {o.risk.length === 0 ? <p className="mt-3 text-sm text-ink-500">{t("risk.empty")}</p> : null}
              <ul className="mt-2 divide-y divide-ink-100">
                {o.risk.map((r) => (
                  <li
                    key={r.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto]"
                  >
                    <Link href={`/projects/${r.id}`} className="font-medium text-ink-900 hover:underline">
                      {r.name}
                      <span className="block text-xs font-normal text-ink-500">
                        <bdi dir="ltr">{r.code}</bdi>
                      </span>
                    </Link>
                    <MoneyText value={r.position} className="font-medium sm:order-last" />
                    <span className="flex flex-wrap gap-1 max-sm:col-span-2">
                      {r.reasons.map((x) => (
                        <StatusChip key={x} tone={RISK_TONE[x] ?? "neutral"}>
                          {t(`risk.${x}`)}
                        </StatusChip>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
            {todayCard}
          </div>

          <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-2">
            <Card>
              <PositionTrendChart data={o.trend} />
            </Card>
            <Card>
              <CollectedSpentChart data={o.series} />
            </Card>
            {o.estimates ? (
              <Card>
                <EstimatesSentChart data={o.estimates} />
              </Card>
            ) : null}
            {o.stock ? (
              <Card>
                <StockBySiteChart sites={o.stock} />
              </Card>
            ) : null}
            {o.pipeline ? (
              <Card>
                <PipelineCard stages={o.pipeline.stages} />
              </Card>
            ) : null}
            {o.kpis.exceptionsToday !== null ? (
              <Card id="today-exceptions" className="scroll-mt-20">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg text-ink-900">{t("todayExceptions.title")}</h2>
                  <Link href="/attendance/exceptions" className="flex min-h-11 items-center text-sm underline">
                    {t("todayExceptions.all")}
                  </Link>
                </div>
                {o.todayExceptions.length === 0 ? (
                  nothing(t("todayExceptions.empty"))
                ) : (
                  <ul className="-mx-3 mt-2 divide-y divide-ink-100">
                    {o.todayExceptions.map((e) => (
                      <li key={e.id}>
                        <LinkRow
                          href="/attendance/exceptions"
                          label={
                            <>
                              <span className="block">
                                {e.employee} · {ta(`kinds.${e.kind}`)}
                              </span>
                              {e.project ? <span className="text-xs text-ink-500">{e.project}</span> : null}
                            </>
                          }
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            ) : null}
            {followUps}
          </div>
        </>
      ) : m ? (
        <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-2">
          {waitingCard}
          {todayCard}
          {followUps}
        </div>
      ) : null}

      {a ? <AccountantSection a={a} showTrend={!o} /> : null}

      {!o && !m ? followUps : null}
    </div>
  );
}
