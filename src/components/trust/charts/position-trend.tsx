"use client";
/** The cash position at the end of each of the last 12 months (ink line), with the exact amounts in a table. */
import { useTranslations } from "next-intl";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DateText } from "@/components/trust/date-text";
import { MoneyText } from "@/components/trust/money-text";
import { formatEGP } from "@/lib/money";
import { ChartFrame } from "./chart-frame";

export function PositionTrendChart({
  data,
}: {
  data: { month: string; collected: string; spent: string; position: string }[];
}) {
  const t = useTranslations("dashboard");
  // chart geometry only (display, not money arithmetic); the table shows the exact amounts
  const points = data.map((d) => ({ m: `${d.month.slice(5, 7)}/${d.month.slice(2, 4)}`, p: Number(d.position) }));
  const empty = data.every((d) => d.position === "0.00" && d.collected === "0.00" && d.spent === "0.00");
  return (
    <ChartFrame
      title={t("trend.title")}
      empty={empty ? t("trend.empty") : null}
      table={{
        head: [t("chart.month"), t("chart.collected"), t("chart.spent"), t("trend.position")],
        rows: data.map((d) => ({
          key: d.month,
          cells: [
            <DateText key="m" value={d.month} />,
            <MoneyText key="c" value={d.collected} />,
            <MoneyText key="s" value={d.spent} />,
            <MoneyText key="p" value={d.position} />,
          ],
        })),
      }}
    >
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
              Math.abs(v) >= 1000 ? t("chart.thousand", { n: Math.round(v / 1000) }) : String(v)
            }
          />
          <ReferenceLine y={0} stroke="var(--ink-400)" />
          <Tooltip
            formatter={(v) => [formatEGP(String(v)), t("trend.position")]}
            contentStyle={{ borderRadius: 12, borderColor: "var(--ink-200)" }}
          />
          <Line dataKey="p" stroke="var(--ink-950)" strokeWidth={2} dot={{ r: 3 }} />
        </LineChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
