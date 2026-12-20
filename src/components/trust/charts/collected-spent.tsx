"use client";
/**
 * Collected (ink) vs spent (gold) per month. Time runs left → right even in RTL (design system: charts keep the
 * reading order of the axis); amounts are isolated LTR. A table with the same numbers follows for screen readers
 * and for anyone who prefers numbers.
 */
import { useTranslations } from "next-intl";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DateText } from "@/components/trust/date-text";
import { MoneyText } from "@/components/trust/money-text";
import { formatEGP } from "@/lib/money";

export function CollectedSpentChart({ data }: { data: { month: string; collected: string; spent: string }[] }) {
  const t = useTranslations("dashboard.chart");
  // chart geometry only (display, not money arithmetic); the table below shows the exact amounts
  const points = data.map((d) => ({
    m: `${d.month.slice(5, 7)}/${d.month.slice(2, 4)}`,
    c: Number(d.collected),
    s: Number(d.spent),
  }));
  const empty = points.every((p) => p.c === 0 && p.s === 0);
  if (empty)
    return (
      <figure className="space-y-3">
        <figcaption className="font-display text-lg text-ink-900">{t("title")}</figcaption>
        <p className="text-sm text-ink-500">{t("empty")}</p>
      </figure>
    );
  return (
    <figure className="space-y-3" aria-describedby="collected-spent-table">
      <figcaption className="font-display text-lg text-ink-900">{t("title")}</figcaption>
      <div dir="ltr" className="h-64 w-full" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={points} accessibilityLayer={false} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--ink-200)" />
            <XAxis dataKey="m" tick={{ fontSize: 12, fill: "var(--ink-500)" }} axisLine={false} tickLine={false} />
            <YAxis
              width={72}
              tick={{ fontSize: 12, fill: "var(--ink-500)" }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v: number) =>
                Math.abs(v) >= 1000 ? t("thousand", { n: Math.round(v / 1000) }) : String(v)
              }
            />
            <Tooltip
              formatter={(v, name) => [formatEGP(String(v)), name === "c" ? t("collected") : t("spent")]}
              contentStyle={{ borderRadius: 12, borderColor: "var(--ink-200)" }}
            />
            <Bar dataKey="c" fill="var(--ink-950)" radius={[6, 6, 0, 0]} maxBarSize={28} />
            <Bar dataKey="s" fill="var(--gold-500)" radius={[6, 6, 0, 0]} maxBarSize={28} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="flex gap-4 text-xs text-ink-700" aria-hidden>
        <span className="inline-flex items-center gap-1">
          <span className="size-3 rounded-sm bg-ink-950" />
          {t("collected")}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-3 rounded-sm bg-gold-500" />
          {t("spent")}
        </span>
      </div>
      <details>
        <summary id="collected-spent-table" className="min-h-11 cursor-pointer text-sm text-ink-700">
          {t("table")}
        </summary>
        <table className="mt-2 w-full text-sm">
          <caption className="sr-only">{t("title")}</caption>
          <thead>
            <tr className="text-ink-500">
              <th className="py-1 text-start font-medium">{t("month")}</th>
              <th className="py-1 text-end font-medium">{t("collected")}</th>
              <th className="py-1 text-end font-medium">{t("spent")}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.month} className="border-t border-ink-100">
                <td className="py-1">
                  <DateText value={d.month} />
                </td>
                <td className="py-1 text-end">
                  <MoneyText value={d.collected} />
                </td>
                <td className="py-1 text-end">
                  <MoneyText value={d.spent} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
