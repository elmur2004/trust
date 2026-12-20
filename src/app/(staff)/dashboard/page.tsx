import { ChevronLeft, CircleCheck } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CollectedSpentChart } from "@/components/trust/charts/collected-spent";
import { DateText } from "@/components/trust/date-text";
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
import { cairoDmy, dmy } from "@/lib/time";
import { overdueNextActions } from "@/modules/crm/repo";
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
  const count = (r: Record<string, number>) => Object.values(r).reduce((x, y) => x + y, 0);

  // one queue from every board: what waits for this person, money decisions first, each with its own screen
  const queue: { key: string; label: string; href: string; figure?: React.ReactNode }[] = [];
  for (const p of o?.decisions.payroll ?? [])
    queue.push({
      key: p.id,
      label: t("decisions.payroll", { month: p.month }),
      href: `/payroll/${p.id}`,
      figure: <MoneyText value={p.net} />,
    });
  for (const v of o?.decisions.variances ?? [])
    queue.push({
      key: v.id,
      label: t("decisions.variance", { material: v.material, project: v.project?.name ?? "" }),
      href: "/approvals",
      figure: v.overCost ? <MoneyText value={v.overCost} /> : undefined,
    });
  const approvals = m ? count(m.inbox.approvals) : count(o?.decisions.approvals ?? {});
  for (const [k, n, href] of [
    ["approvals", approvals, "/approvals"],
    ["reports", m?.inbox.reports, "/reports"],
    ["exceptions", m?.inbox.exceptions, "/attendance/exceptions"],
    ["custody", m?.inbox.custody, "/custody"],
    ["overtime", m?.inbox.overtime, "/payroll/overtime"],
  ] as const)
    if (n) queue.push({ key: k, label: t(`inbox.${k}`), href, figure: nf.format(n) });

  const queueCard =
    o || m ? (
      <Card className={o ? "lg:col-span-2" : undefined} data-testid="decision-queue">
        <h2 className="font-display text-lg text-ink-900">{t("decisions.title")}</h2>
        {queue.length === 0 ? (
          <p className="mt-3 flex items-center gap-2 text-sm text-ink-500">
            <CircleCheck className="size-4 text-success-600" aria-hidden />
            {t("decisions.empty")}
          </p>
        ) : (
          <ul className="-mx-3 mt-2 divide-y divide-ink-100">
            {queue.map((q) => (
              <li key={q.key}>
                <Link
                  href={q.href}
                  className="flex min-h-12 flex-wrap items-center gap-x-3 rounded-lg px-3 py-2.5 text-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold-500"
                >
                  <span className="min-w-0 flex-1 basis-24 text-ink-900">{q.label}</span>
                  {q.figure ? (
                    <span className="text-[min(1em,4.5vw)] font-medium text-ink-900 tabular">{q.figure}</span>
                  ) : null}
                  <ChevronLeft className="size-4 shrink-0 text-ink-400 ltr:-scale-x-100" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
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
              <StatusChip tone={!s.morning ? "warning" : s.morning === "NO_WORK_TODAY" ? "neutral" : "success"}>
                {!s.morning
                  ? t("today.silent")
                  : s.morning === "NO_WORK_TODAY"
                    ? t("today.noWork")
                    : t("today.running")}
              </StatusChip>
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
            {queueCard}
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

          <div className="phone-pair gap-3 [--pair-min:9.25rem] sm:grid-cols-2 md:gap-4 lg:grid-cols-3 xl:grid-cols-5">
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
              className="max-lg:col-span-full max-lg:[&:nth-child(even)]:col-span-1"
            />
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

          <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-3">
            <Card className={followUps ? "lg:col-span-2" : "lg:col-span-3"}>
              <CollectedSpentChart data={o.series} />
            </Card>
            {followUps}
          </div>
        </>
      ) : m ? (
        <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-2">
          {queueCard}
          {todayCard}
          {followUps}
        </div>
      ) : null}

      {a ? (
        <section className="space-y-3 md:space-y-4" aria-labelledby="acc-h">
          <h2 id="acc-h" className="font-display text-lg text-ink-900">
            {t("accountant.title")}
          </h2>
          <div className="phone-pair gap-3 [--pair-min:9.25rem] sm:grid-cols-2 md:gap-4 lg:grid-cols-4">
            <KpiCard
              label={t("accountant.overdue")}
              value={<MoneyText value={a.overdue.open} />}
              footer={t("accountant.overdueBody", { n: a.overdue.count })}
              href="/finance/invoices"
              tone={a.overdue.count > 0 ? "attention" : "default"}
            />
            <KpiCard label={t("accountant.suggestions")} value={nf.format(a.suggestions)} href="/finance/locks" />
            <KpiCard
              label={t("accountant.custody")}
              value={<MoneyText value={a.custody.amount} />}
              footer={t("accountant.custodyBody", { n: a.custody.count })}
              href="/custody"
            />
            <KpiCard
              label={t("accountant.contractors")}
              value={<MoneyText value={a.contractors.amount} />}
              footer={t("accountant.contractorsBody", { n: a.contractors.count })}
            />
          </div>
          <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-display text-base text-ink-900">{t("accountant.dueWeek")}</h3>
                <MoneyText value={a.dueTotal} className="font-medium text-ink-900" />
              </div>
              {a.due.length === 0 ? <p className="mt-2 text-sm text-ink-500">{t("accountant.noDue")}</p> : null}
              <ul className="-mx-3 mt-2 divide-y divide-ink-100 text-sm">
                {a.due.map((i) => (
                  <li key={i.id}>
                    <Link
                      href={`/finance/invoices/${i.id}`}
                      className="grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 rounded-lg px-3 py-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold-500"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-ink-900">
                          {i.client}
                          {i.project ? ` · ${i.project}` : ""}
                        </span>
                        <span className="text-xs text-ink-500">
                          <bdi dir="ltr">{i.number}</bdi>
                          {i.dueDate ? (
                            <>
                              {" · "}
                              <DateText value={i.dueDate} />
                            </>
                          ) : null}
                        </span>
                      </span>
                      <MoneyText value={i.open} className="font-medium text-ink-900" />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
            <Card>
              <h3 className="font-display text-base text-ink-900">{t("accountant.payroll")}</h3>
              {a.payroll ? (
                <Link
                  href={`/payroll/${a.payroll.id}`}
                  className="-mx-3 mt-2 flex items-center gap-3 rounded-lg px-3 py-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold-500"
                >
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="block text-sm font-medium text-ink-900">
                      {t("accountant.payrollMonth", { month: a.payroll.month })}
                    </span>
                    <StatusChip tone="info">
                      {(await getTranslations("payroll"))(`statuses.${a.payroll.status}`)}
                    </StatusChip>
                    {a.payroll.windowEndsAt && a.payroll.status === "DISPUTE_WINDOW" ? (
                      <span className="block text-xs text-ink-500">
                        {t("accountant.window", { date: cairoDmy(a.payroll.windowEndsAt) })}
                      </span>
                    ) : null}
                    {a.payroll.payoutDate ? (
                      <span className="block text-xs text-ink-500">
                        {t("accountant.payout", { date: dmy(a.payroll.payoutDate) })}
                      </span>
                    ) : null}
                  </span>
                  <ChevronLeft className="size-4 shrink-0 text-ink-400 ltr:-scale-x-100" aria-hidden />
                </Link>
              ) : (
                <p className="mt-2 text-sm text-ink-500">{t("accountant.noPayroll")}</p>
              )}
            </Card>
          </div>
        </section>
      ) : null}

      {!o && !m ? followUps : null}
    </div>
  );
}
