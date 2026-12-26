/**
 * The frame every chart shares: a title, the drawing (hidden from screen readers), a legend and the same numbers as
 * a table. With nothing to draw it says so instead of drawing an empty axis.
 */
import { useTranslations } from "next-intl";

export function ChartFrame({
  title,
  empty,
  actions,
  legend,
  table,
  children,
}: {
  title: string;
  /** Said instead of the chart when there is nothing in it. */
  empty: string | null;
  actions?: React.ReactNode;
  legend?: { label: string; className: string }[];
  table: { head: string[]; rows: { key: string; cells: React.ReactNode[] }[] };
  children: React.ReactNode;
}) {
  const t = useTranslations("dashboard.chart");
  return (
    <figure className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <figcaption className="font-display text-lg text-ink-900">{title}</figcaption>
        {empty ? null : actions}
      </div>
      {empty ? (
        <p className="text-sm text-ink-500">{empty}</p>
      ) : (
        <>
          <div dir="ltr" className="h-64 w-full" aria-hidden>
            {children}
          </div>
          {legend ? (
            <div className="flex flex-wrap gap-4 text-xs text-ink-700" aria-hidden>
              {legend.map((l) => (
                <span key={l.label} className="inline-flex items-center gap-1">
                  <span className={`size-3 rounded-sm ${l.className}`} />
                  {l.label}
                </span>
              ))}
            </div>
          ) : null}
          <details>
            <summary className="min-h-11 cursor-pointer text-sm text-ink-700">{t("table")}</summary>
            <div className="overflow-x-auto">
              <table className="mt-2 w-full text-sm">
                <caption className="sr-only">{title}</caption>
                <thead>
                  <tr className="text-ink-500">
                    {table.head.map((h, i) => (
                      <th key={h} scope="col" className={`py-1 font-medium ${i ? "ps-3 text-end" : "text-start"}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((r) => (
                    <tr key={r.key} className="border-t border-ink-100">
                      {r.cells.map((c, i) => (
                        <td key={i} className={`py-1 ${i ? "ps-3 text-end tabular" : ""}`}>
                          {c}
                        </td>
                      ))}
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
