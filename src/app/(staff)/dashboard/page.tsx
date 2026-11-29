import { AlertTriangle, Banknote, Building2, ClipboardCheck, Coins, Inbox, Wallet } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CollectedSpentChart } from "@/components/trust/charts/collected-spent";
import { HeroKpiCard, KpiCard } from "@/components/trust/kpi-card";
import { MoneyText } from "@/components/trust/money-text";
import { PageHeader } from "@/components/trust/page-header";
import { StatusChip } from "@/components/trust/status-chip";
import { Card } from "@/components/ui/skeleton";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { formatEGP, isNegativeMoney } from "@/lib/money";
import { cairoDmy } from "@/lib/time";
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
  const inboxTotal = m
    ? Object.values(m.inbox.approvals).reduce((x, y) => x + y, 0) +
      (m.inbox.reports ?? 0) +
      (m.inbox.exceptions ?? 0) +
      (m.inbox.custody ?? 0) +
      (m.inbox.overtime ?? 0)
    : 0;

  return (
    <div className="space-y-6">
      <PageHeader title={t("welcome", { name: ctx.name ?? "" })} subtitle={t("subtitle")} />

      {o ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <KpiCard
              label={t("kpi.activeProjects")}
              value={nf.format(o.kpis.activeProjects)}
              icon={<Building2 aria-hidden />}
            />
            <KpiCard
              label={t("kpi.collected")}
              value={<MoneyText value={o.kpis.collectedThisMonth} />}
              icon={<Banknote aria-hidden />}
            />
            <KpiCard
              label={t("kpi.spent")}
              value={<MoneyText value={o.kpis.spentThisMonth} />}
              icon={<Coins aria-hidden />}
            />
            <Link
              href="/finance/invoices"
              className="block rounded-card focus-visible:outline-2 focus-visible:outline-gold-500"
            >
              <KpiCard
                label={t("kpi.receivables")}
                value={<MoneyText value={o.kpis.receivables} />}
                icon={<Wallet aria-hidden />}
              />
            </Link>
            {o.kpis.pipeline !== null ? (
              <Link
                href="/estimates"
                className="block rounded-card focus-visible:outline-2 focus-visible:outline-gold-500"
              >
                <KpiCard
                  label={t("kpi.pipeline")}
                  value={<MoneyText value={o.kpis.pipeline} />}
                  footer={t("kpi.pipelineCount", { n: o.kpis.pipelineCount ?? 0 })}
                  icon={<ClipboardCheck aria-hidden />}
                />
              </Link>
            ) : null}
            {o.kpis.exceptionsToday !== null ? (
              <Link
                href="/attendance/exceptions"
                className="block rounded-card focus-visible:outline-2 focus-visible:outline-gold-500"
              >
                <KpiCard
                  label={t("kpi.exceptionsToday")}
                  value={nf.format(o.kpis.exceptionsToday)}
                  icon={<AlertTriangle aria-hidden />}
                />
              </Link>
            ) : null}
          </div>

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
                {t("hero.body")} · {t("hero.month", { amount: formatEGP(o.hero.monthDelta) })} ·{" "}
                {t("hero.prev", { amount: formatEGP(o.hero.prevDelta) })}
              </>
            }
          />

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="space-y-3 lg:col-span-2">
              <h2 className="font-display text-lg text-ink-900">{t("risk.title")}</h2>
              {o.risk.length === 0 ? <p className="text-sm text-ink-500">{t("risk.empty")}</p> : null}
              <ul className="divide-y divide-ink-100">
                {o.risk.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
                    <Link
                      href={`/projects/${r.id}`}
                      className="min-w-0 flex-1 font-medium text-ink-900 hover:underline"
                    >
                      {r.name}
                      <span className="block text-xs text-ink-500">
                        <bdi dir="ltr">{r.code}</bdi>
                      </span>
                    </Link>
                    <span className="flex flex-wrap gap-1">
                      {r.reasons.map((x) => (
                        <StatusChip key={x} tone={RISK_TONE[x] ?? "neutral"}>
                          {t(`risk.${x}`)}
                        </StatusChip>
                      ))}
                    </span>
                    <MoneyText value={r.position} />
                  </li>
                ))}
              </ul>
            </Card>
            <Card className="space-y-3">
              <h2 className="font-display text-lg text-ink-900">{t("decisions.title")}</h2>
              {o.decisions.payroll.length === 0 &&
              Object.keys(o.decisions.approvals).length === 0 &&
              o.decisions.variances.length === 0 ? (
                <p className="text-sm text-ink-500">{t("decisions.empty")}</p>
              ) : null}
              <ul className="space-y-2 text-sm">
                {o.decisions.payroll.map((p) => (
                  <li key={p.id}>
                    <Link
                      href={`/payroll/${p.id}`}
                      className="flex min-h-11 items-center justify-between gap-2 rounded-2xl bg-gold-50 px-3 hover:bg-gold-100"
                    >
                      <span>{t("decisions.payroll", { month: p.month })}</span>
                      <MoneyText value={p.net} />
                    </Link>
                  </li>
                ))}
                {Object.keys(o.decisions.approvals).length ? (
                  <li>
                    <Link
                      href="/approvals"
                      className="flex min-h-11 items-center rounded-2xl bg-ink-100 px-3 hover:bg-ink-200"
                    >
                      {t("decisions.approvals", {
                        n: Object.values(o.decisions.approvals).reduce((x, y) => x + y, 0),
                      })}
                    </Link>
                  </li>
                ) : null}
                {o.decisions.variances.map((v) => (
                  <li key={v.id}>
                    <Link
                      href="/approvals"
                      className="flex min-h-11 items-center justify-between gap-2 rounded-2xl bg-ink-100 px-3 hover:bg-ink-200"
                    >
                      <span className="min-w-0 truncate">
                        {t("decisions.variance", { material: v.material, project: v.project?.name ?? "" })}
                      </span>
                      {v.overCost ? <MoneyText value={v.overCost} /> : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          <Card>
            <CollectedSpentChart data={o.series} />
          </Card>
        </>
      ) : null}

      {m ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="space-y-3">
            <h2 className="font-display text-lg text-ink-900">
              <Inbox aria-hidden className="me-2 inline size-5" />
              {t("inbox.title")}
            </h2>
            {inboxTotal === 0 ? <p className="text-sm text-ink-500">{t("inbox.empty")}</p> : null}
            <ul className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  ["approvals", Object.values(m.inbox.approvals).reduce((x, y) => x + y, 0), "/approvals"],
                  ["reports", m.inbox.reports, "/reports"],
                  ["exceptions", m.inbox.exceptions, "/attendance/exceptions"],
                  ["custody", m.inbox.custody, "/custody"],
                  ["overtime", m.inbox.overtime, "/payroll/overtime"],
                ] as const
              )
                .filter(([, n]) => n !== null && n !== 0)
                .map(([k, n, href]) => (
                  <li key={k}>
                    <Link
                      href={href}
                      className="flex min-h-14 items-center justify-between gap-2 rounded-2xl bg-surface-2 px-4 ring-1 ring-ink-200 hover:bg-ink-100"
                    >
                      <span className="text-sm text-ink-700">{t(`inbox.${k}`)}</span>
                      <span className="font-display text-2xl text-ink-900 tabular">{nf.format(n ?? 0)}</span>
                    </Link>
                  </li>
                ))}
            </ul>
          </Card>
          <Card className="space-y-3">
            <h2 className="font-display text-lg text-ink-900">{t("today.title")}</h2>
            <div className="grid grid-cols-1 gap-2 text-center min-[420px]:grid-cols-3">
              {(
                [
                  ["checkedIn", m.today.checkedIn],
                  ["onSite", m.today.onSite],
                  ["pingsMissed", m.today.pingsMissed],
                ] as const
              ).map(([k, n]) => (
                <div key={k} className="rounded-2xl bg-surface-2 p-3 ring-1 ring-ink-200">
                  <p className="font-display text-2xl text-ink-900 tabular">{nf.format(n)}</p>
                  <p className="text-xs text-ink-500">{t(`today.${k}`)}</p>
                </div>
              ))}
            </div>
            <ul className="divide-y divide-ink-100 text-sm">
              {m.today.sites.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0 truncate text-ink-900">{s.name}</span>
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
          </Card>
        </div>
      ) : null}

      {a ? (
        <section className="space-y-3" aria-labelledby="acc-h">
          <h2 id="acc-h" className="font-display text-lg text-ink-900">
            {t("accountant.title")}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Link
              href="/finance/invoices"
              className="block rounded-card focus-visible:outline-2 focus-visible:outline-gold-500"
            >
              <KpiCard
                label={t("accountant.overdue")}
                value={<MoneyText value={a.overdue.open} />}
                footer={t("accountant.overdueBody", { n: a.overdue.count })}
              />
            </Link>
            <Link
              href="/finance/locks"
              className="block rounded-card focus-visible:outline-2 focus-visible:outline-gold-500"
            >
              <KpiCard label={t("accountant.suggestions")} value={nf.format(a.suggestions)} />
            </Link>
            <Link href="/custody" className="block rounded-card focus-visible:outline-2 focus-visible:outline-gold-500">
              <KpiCard
                label={t("accountant.custody")}
                value={<MoneyText value={a.custody.amount} />}
                footer={t("accountant.custodyBody", { n: a.custody.count })}
              />
            </Link>
            <KpiCard
              label={t("accountant.contractors")}
              value={<MoneyText value={a.contractors.amount} />}
              footer={t("accountant.contractorsBody", { n: a.contractors.count })}
            />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="space-y-2 lg:col-span-2">
              <h3 className="font-display text-base text-ink-900">
                {t("accountant.dueWeek")} · <MoneyText value={a.dueTotal} />
              </h3>
              {a.due.length === 0 ? <p className="text-sm text-ink-500">{t("accountant.noDue")}</p> : null}
              <ul className="divide-y divide-ink-100 text-sm">
                {a.due.map((i) => (
                  <li key={i.id}>
                    <Link
                      href={`/finance/invoices/${i.id}`}
                      className="flex min-h-11 flex-wrap items-center gap-2 py-2 hover:bg-ink-100"
                    >
                      <bdi dir="ltr" className="font-medium text-ink-900">
                        {i.number}
                      </bdi>
                      <span className="min-w-0 flex-1 truncate text-ink-700">
                        {i.client}
                        {i.project ? ` · ${i.project}` : ""}
                      </span>
                      {i.dueDate ? (
                        <bdi dir="ltr" className="text-ink-500">
                          {i.dueDate.split("-").reverse().join("/")}
                        </bdi>
                      ) : null}
                      <MoneyText value={i.open} />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
            <Card className="space-y-2">
              <h3 className="font-display text-base text-ink-900">{t("accountant.payroll")}</h3>
              {a.payroll ? (
                <Link
                  href={`/payroll/${a.payroll.id}`}
                  className="block space-y-1 rounded-2xl bg-surface-2 p-3 ring-1 ring-ink-200 hover:bg-ink-100"
                >
                  <p className="font-medium text-ink-900">{t("accountant.payrollMonth", { month: a.payroll.month })}</p>
                  <StatusChip tone="info">
                    {(await getTranslations("payroll"))(`statuses.${a.payroll.status}`)}
                  </StatusChip>
                  {a.payroll.windowEndsAt && a.payroll.status === "DISPUTE_WINDOW" ? (
                    <p className="text-xs text-ink-500">
                      {t("accountant.window", { date: cairoDmy(a.payroll.windowEndsAt) })}
                    </p>
                  ) : null}
                  {a.payroll.payoutDate ? (
                    <p className="text-xs text-ink-500">
                      {t("accountant.payout", { date: a.payroll.payoutDate.split("-").reverse().join("/") })}
                    </p>
                  ) : null}
                </Link>
              ) : (
                <p className="text-sm text-ink-500">{t("accountant.noPayroll")}</p>
              )}
            </Card>
          </div>
        </section>
      ) : null}

      {overdue.length ? (
        <Card className="space-y-2">
          <h2 className="font-display text-base text-ink-900">{t("overdueFollowUps")}</h2>
          <ul className="divide-y divide-ink-100 text-sm">
            {overdue.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                <Link href={`/clients/${c.id}`} className="font-medium text-ink-900 hover:underline">
                  {c.name}
                </Link>
                <span className="truncate text-danger-600">{c.nextAction}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
