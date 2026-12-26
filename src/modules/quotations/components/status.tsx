"use client";
import { useTranslations } from "next-intl";
import { StatusChip } from "@/components/trust/status-chip";
import { STATUS_TONE, type DisplayStatus } from "../status";

/** `status` is the display status (paid and part paid included), see ../status.ts. */
export function QuotationStatusChip({ status }: { status: string }) {
  const t = useTranslations("quotations.status");
  return (
    <StatusChip tone={STATUS_TONE[status as DisplayStatus] ?? "neutral"}>
      {t.has(status) ? t(status) : status}
    </StatusChip>
  );
}
