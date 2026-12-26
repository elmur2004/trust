"use client";
import { useTranslations } from "next-intl";
import { StatusChip } from "@/components/trust/status-chip";

/** "عاجلة" on every list a task appears in (priority 1). */
export function UrgentChip({ priority }: { priority: number }) {
  const t = useTranslations("tasks");
  return priority === 1 ? <StatusChip tone="danger">{t("priorities.1")}</StatusChip> : null;
}
