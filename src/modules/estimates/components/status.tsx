"use client";
import { useTranslations } from "next-intl";
import { StatusChip } from "@/components/trust/status-chip";

const TONE = {
  DRAFT: "neutral",
  IN_REVIEW: "warning",
  APPROVED_INTERNAL: "info",
  SENT: "gold",
  ACCEPTED: "success",
  REJECTED: "danger",
  SUPERSEDED: "neutral",
  EXPIRED: "neutral",
} as const;

export function EstimateStatusChip({ status }: { status: string }) {
  const t = useTranslations("estimates.status");
  return (
    <StatusChip tone={TONE[status as keyof typeof TONE] ?? "neutral"}>{t.has(status) ? t(status) : status}</StatusChip>
  );
}
