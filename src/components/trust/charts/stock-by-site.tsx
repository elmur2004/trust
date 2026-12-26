/** Plan against actual per site: striped plan bar, ink actual, red tip when over; over-plan sites come first. */
import Link from "next/link";
import { useTranslations } from "next-intl";
import { MoneyText } from "@/components/trust/money-text";
import { PlanBar } from "@/components/trust/plan-bar";
import { StatusChip } from "@/components/trust/status-chip";

export interface SiteStockRow {
  projectId: string;
  name: string;
  overCount: number;
  plannedValue: string;
  actualValue: string;
  percent: string | null;
  worst: { name: string; percent: string | null } | null;
}

export function StockBySiteChart({ sites }: { sites: SiteStockRow[] }) {
  const t = useTranslations("dashboard");
  return (
    <figure className="space-y-3">
      <figcaption>
        <span className="block font-display text-lg text-ink-900">{t("stock.title")}</span>
        {sites.length ? <span className="text-xs text-ink-500">{t("stock.hint")}</span> : null}
      </figcaption>
      {sites.length === 0 ? (
        <p className="text-sm text-ink-500">{t("stock.empty")}</p>
      ) : (
        <>
          <ul className="divide-y divide-ink-100">
            {sites.map((s) => (
              <li key={s.projectId}>
                <Link
                  href={`/projects/${s.projectId}/store${s.overCount ? "?filter=over" : ""}`}
                  className="block min-h-12 space-y-1.5 rounded-lg py-2.5 hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold-500"
                >
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <span className="min-w-0 flex-1 basis-32 truncate font-medium text-ink-900">{s.name}</span>
                    {s.overCount ? <StatusChip tone="danger">{t("stock.over", { n: s.overCount })}</StatusChip> : null}
                    <span className="text-ink-700 tabular">
                      {s.percent === null ? t("stock.noCost") : <bdi dir="ltr">{s.percent}%</bdi>}
                    </span>
                  </span>
                  <PlanBar percent={s.percent} label={t("stock.meter", { name: s.name })} />
                  {s.worst ? (
                    <span className="block text-xs text-ink-500">
                      {s.worst.percent === null
                        ? t("stock.unplanned", { name: s.worst.name })
                        : t("stock.worst", { name: s.worst.name, percent: s.worst.percent })}
                    </span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
          <details>
            <summary className="min-h-11 cursor-pointer text-sm text-ink-700">{t("chart.table")}</summary>
            <div className="overflow-x-auto">
              <table className="mt-2 w-full text-sm">
                <caption className="sr-only">{t("stock.title")}</caption>
                <thead>
                  <tr className="text-ink-500">
                    <th scope="col" className="py-1 text-start font-medium">
                      {t("stock.site")}
                    </th>
                    <th scope="col" className="py-1 ps-3 text-end font-medium">
                      {t("stock.planned")}
                    </th>
                    <th scope="col" className="py-1 ps-3 text-end font-medium">
                      {t("stock.actual")}
                    </th>
                    <th scope="col" className="py-1 ps-3 text-end font-medium">
                      {t("stock.percent")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sites.map((s) => (
                    <tr key={s.projectId} className="border-t border-ink-100">
                      <th scope="row" className="py-1 text-start font-normal">
                        {s.name}
                      </th>
                      <td className="py-1 ps-3 text-end">
                        <MoneyText value={s.plannedValue} />
                      </td>
                      <td className="py-1 ps-3 text-end">
                        <MoneyText value={s.actualValue} />
                      </td>
                      <td className="py-1 ps-3 text-end tabular">
                        {s.percent === null ? "—" : <bdi dir="ltr">{s.percent}%</bdi>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </figure>
  );
}
