"use client";
import { useTranslations } from "next-intl";
import { StatusChip } from "@/components/trust/status-chip";

const TONE = {
  DRAFT: "neutral",
  SENT: "gold",
  ACCEPTED: "success",
  REJECTED: "danger",
  EXPIRED: "neutral",
  INVOICED: "info",
} as const;

export function QuotationStatusChip({ status }: { status: string }) {
  const t = useTranslations("quotations.status");
  return (
    <StatusChip tone={TONE[status as keyof typeof TONE] ?? "neutral"}>{t.has(status) ? t(status) : status}</StatusChip>
  );
}
