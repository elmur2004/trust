/** The accounts board: the cash position, what is owed, money and goods with no paper yet, locks and payroll. */
import { getTranslations } from "next-intl/server";
import { PositionTrendChart } from "@/components/trust/charts/position-trend";
import { DateText } from "@/components/trust/date-text";
import { KpiCard } from "@/components/trust/kpi-card";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Card } from "@/components/ui/skeleton";
import { cairoDmy, dmy } from "@/lib/time";
import type { AccountantBoard } from "../repo";
import { LinkRow } from "./link-row";

const list = "-mx-3 mt-2 divide-y divide-ink-100";

export async function AccountantSection({ a, showTrend }: { a: AccountantBoard; showTrend: boolean }) {
  const t = await getTranslations("dashboard");
  const tp = await getTranslations("payroll");
  const nf = new Intl.NumberFormat("en-US");

  const invoices = (rows: AccountantBoard["due"], empty: string) =>
    rows.length === 0 ? (
      <p className="mt-2 text-sm text-ink-500">{empty}</p>
    ) : (
      <ul className={list}>
        {rows.map((i) => (
          <li key={i.id}>
            <LinkRow
              href={`/finance/invoices/${i.id}`}
              label={
                <>
                  <span className="block">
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
                </>
              }
              figure={<MoneyText value={i.open} />}
            />
          </li>
        ))}
      </ul>
    );

  const heading = (text: string, figure?: React.ReactNode) => (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="font-display text-base text-ink-900">{text}</h3>
      {figure ? <span className="font-medium text-ink-900 tabular">{figure}</span> : null}
    </div>
  );

  return (
    <section className="space-y-3 md:space-y-4" aria-labelledby="acc-h">
      <h2 id="acc-h" className="font-display text-lg text-ink-900">
        {t("accountant.title")}
      </h2>
      <div className="phone-pair gap-3 [--pair-min:9.25rem] sm:grid-cols-2 md:gap-4 lg:grid-cols-3">
        <KpiCard
          label={t("accountant.position")}
          value={<MoneyText value={a.position.now} />}
          href="/finance/positions"
        />
        <KpiCard
          label={t("accountant.overdue")}
          value={<MoneyText value={a.overdue.open} />}
          footer={t("accountant.overdueBody", { n: a.overdue.count })}
          href="#overdue"
          tone={a.overdue.count > 0 ? "attention" : "default"}
        />
        <KpiCard label={t("accountant.suggestions")} value={nf.format(a.suggestions)} href="/finance/locks" />
        <KpiCard label={t("accountant.locked")} value={nf.format(a.locked)} href="/finance/locks" />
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
          href="/finance/contractor-payments"
        />
      </div>

      {/* the owner already has this chart above */}
      {showTrend ? (
        <Card>
          <PositionTrendChart data={a.position.trend} />
        </Card>
      ) : null}

      <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-2">
        <Card>
          {heading(t("accountant.dueWeek"), <MoneyText value={a.dueTotal} />)}
          <p className="text-xs text-ink-500">{t("accountant.dueCount", { n: a.dueCount })}</p>
          {invoices(a.due, t("accountant.noDue"))}
        </Card>
        <Card id="overdue" className="scroll-mt-20">
          {heading(t("accountant.overdueList"), <MoneyText value={a.overdue.open} />)}
          {invoices(a.overdue.rows, t("accountant.noOverdue"))}
        </Card>
        <Card>
          {heading(t("accountant.credits"), <MoneyText value={a.credits.total} />)}
          {a.credits.rows.length === 0 ? (
            <p className="mt-2 text-sm text-ink-500">{t("accountant.noCredits")}</p>
          ) : (
            <ul className={list}>
              {a.credits.rows.map((c) => (
                <li key={c.id}>
                  <LinkRow
                    href="/finance/payments"
                    label={
                      <>
                        <span className="block">{c.client}</span>
                        <span className="text-xs text-ink-500">
                          <DateText value={c.receivedAt} />
                        </span>
                      </>
                    }
                    figure={<MoneyText value={c.credit} />}
                  />
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          {heading(t("accountant.unbilled"), a.unbilled.total ? nf.format(a.unbilled.total) : null)}
          {a.unbilled.total > a.unbilled.rows.length ? (
            <p className="text-xs text-ink-500">
              {t("accountant.unbilledShown", { shown: a.unbilled.rows.length, total: a.unbilled.total })}
            </p>
          ) : null}
          {a.unbilled.rows.length === 0 ? (
            <p className="mt-2 text-sm text-ink-500">{t("accountant.noUnbilled")}</p>
          ) : (
            <ul className={list}>
              {a.unbilled.rows.map((m) => (
                <li key={m.id}>
                  <LinkRow
                    href="/finance/bills?tab=receipts"
                    label={
                      <>
                        <span className="block">
                          {m.material} · {m.site.name}
                        </span>
                        <span className="text-xs text-ink-500">
                          {m.supplier.name} · <DateText value={m.date} />
                        </span>
                      </>
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          {heading(t("accountant.payroll"))}
          {a.payroll ? (
            <div className="-mx-3 mt-2">
              <LinkRow
                href={`/payroll/${a.payroll.id}`}
                label={
                  <span className="space-y-1">
                    <span className="block font-medium">
                      {t("accountant.payrollMonth", { month: a.payroll.month })}
                    </span>
                    <StatusChip tone="info">{tp(`statuses.${a.payroll.status}`)}</StatusChip>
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
                }
              />
            </div>
          ) : (
            <p className="mt-2 text-sm text-ink-500">{t("accountant.noPayroll")}</p>
          )}
        </Card>
      </div>
    </section>
  );
}
