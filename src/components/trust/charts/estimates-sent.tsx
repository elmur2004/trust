"use client";
/** Estimates sent (gold) and accepted (ink) per month, by count or by value. */
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DateText } from "@/components/trust/date-text";
import { MoneyText } from "@/components/trust/money-text";
import { Button } from "@/components/ui/button";
import { formatEGP } from "@/lib/money";
import { ChartFrame } from "./chart-frame";

export interface EstimateMonth {
  month: string;
  sent: number;
  sentValue: string;
  accepted: number;
  acceptedValue: string;
}

export function EstimatesSentChart({ data }: { data: EstimateMonth[] }) {
  const t = useTranslations("dashboard");
  const [by, setBy] = useState<"count" | "value">("count");
  // chart geometry only; the table shows the exact amounts
  const points = data.map((d) => ({
    m: `${d.month.slice(5, 7)}/${d.month.slice(2, 4)}`,
    s: by === "count" ? d.sent : Number(d.sentValue),
    a: by === "count" ? d.accepted : Number(d.acceptedValue),
  }));
  const empty = data.every((d) => d.sent === 0 && d.accepted === 0);
  return (
    <ChartFrame
      title={t("sentAccepted.title")}
      empty={empty ? t("sentAccepted.empty") : null}
      actions={
        <div className="flex gap-1" role="group" aria-label={t("sentAccepted.view")}>
          {(["count", "value"] as const).map((k) => (
            <Button
              key={k}
              type="button"
              size="sm"
              variant={by === k ? "tonal" : "ghost"}
              aria-pressed={by === k}
              onClick={() => setBy(k)}
            >
              {t(k === "count" ? "sentAccepted.byCount" : "sentAccepted.byValue")}
            </Button>
          ))}
        </div>
      }
      legend={[
        { label: t("sentAccepted.sent"), className: "bg-gold-500" },
        { label: t("sentAccepted.accepted"), className: "bg-ink-950" },
      ]}
      table={{
        head: [
          t("chart.month"),
          t("sentAccepted.sent"),
          t("sentAccepted.sentValue"),
          t("sentAccepted.accepted"),
          t("sentAccepted.acceptedValue"),
        ],
        rows: data.map((d) => ({
          key: d.month,
          cells: [
            <DateText key="m" value={d.month} />,
            d.sent,
            <MoneyText key="s" value={d.sentValue} />,
            d.accepted,
            <MoneyText key="a" value={d.acceptedValue} />,
          ],
        })),
      }}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} accessibilityLayer={false} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--ink-200)" />
          <XAxis dataKey="m" tick={{ fontSize: 12, fill: "var(--ink-500)" }} axisLine={false} tickLine={false} />
          <YAxis
            width={by === "count" ? 32 : 72}
            allowDecimals={false}
            tick={{ fontSize: 12, fill: "var(--ink-500)" }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) =>
              Math.abs(v) >= 1000 ? t("chart.thousand", { n: Math.round(v / 1000) }) : String(v)
            }
          />
          <Tooltip
            formatter={(v, name) => [
              by === "count" ? String(v) : formatEGP(String(v)),
              name === "s" ? t("sentAccepted.sent") : t("sentAccepted.accepted"),
            ]}
            contentStyle={{ borderRadius: 12, borderColor: "var(--ink-200)" }}
          />
          <Bar dataKey="s" fill="var(--gold-500)" radius={[6, 6, 0, 0]} maxBarSize={20} />
          <Bar dataKey="a" fill="var(--ink-950)" radius={[6, 6, 0, 0]} maxBarSize={20} />
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
