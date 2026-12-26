"use client";
/**
 * The cash position (collected − spent) at the end of each of the last 12 months: one line with the zero line marked,
 * time running left → right even in RTL, and a table with the same figures.
 */
import { useTranslations } from "next-intl";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { MoneyText } from "@/components/trust/money-text";
import { formatEGP } from "@/lib/money";

export interface TrendPoint {
  month: string;
  collected: string;
  spent: string;
  position: string;
}

const label = (month: string) => `${month.slice(5, 7)}/${month.slice(2, 4)}`;

export function PositionTrend({ data }: { data: TrendPoint[] }) {
  const t = useTranslations("positions.trend");
  // chart geometry only (display, not money arithmetic); the table shows the exact amounts
  const points = data.map((d) => ({ m: label(d.month), v: Number(d.position) }));
  const empty = data.every((d) => d.position === "0.00" && d.collected === "0.00" && d.spent === "0.00");
  const title = <figcaption className="font-display text-lg text-ink-900">{t("title")}</figcaption>;
  if (empty)
    return (
      <figure className="space-y-3">
        {title}
        <p className="text-sm text-ink-500">{t("empty")}</p>
      </figure>
    );
  return (
    <figure className="space-y-3">
      {title}
      <div dir="ltr" className="h-56 w-full" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} accessibilityLayer={false} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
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
            <ReferenceLine y={0} stroke="var(--ink-500)" strokeDasharray="4 4" />
            <Tooltip
              formatter={(v) => [formatEGP(String(v)), t("position")]}
              contentStyle={{ borderRadius: 12, borderColor: "var(--ink-200)" }}
            />
            <Line
              type="monotone"
              dataKey="v"
              stroke="var(--ink-950)"
              strokeWidth={2}
              dot={{ r: 3, fill: "var(--ink-950)" }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <details>
        <summary className="min-h-11 cursor-pointer text-sm text-ink-700">{t("table")}</summary>
        <div className="overflow-x-auto">
          <table className="mt-2 w-full text-sm">
            <caption className="sr-only">{t("title")}</caption>
            <thead>
              <tr className="text-ink-500">
                <th className="py-1 text-start font-medium">{t("month")}</th>
                <th className="py-1 text-end font-medium">{t("collected")}</th>
                <th className="py-1 text-end font-medium">{t("spent")}</th>
                <th className="py-1 text-end font-medium">{t("position")}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.month} className="border-t border-ink-100">
                  <td className="py-1">
                    <bdi dir="ltr">{label(d.month)}</bdi>
                  </td>
                  <td className="py-1 text-end">
                    <MoneyText value={d.collected} currency={false} />
                  </td>
                  <td className="py-1 text-end">
                    <MoneyText value={d.spent} currency={false} />
                  </td>
                  <td className="py-1 text-end">
                    <MoneyText value={d.position} currency={false} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
