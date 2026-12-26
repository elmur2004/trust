"use client";
import { useTranslations } from "next-intl";
import { StatusChip } from "@/components/trust/status-chip";

const TONE = {
  PLANNED: "info",
  ACTIVE: "success",
  ON_HOLD: "warning",
  HANDED_OVER: "gold",
  CLOSED: "neutral",
  CANCELLED: "neutral",
} as const;

export function ProjectStatusChip({ status }: { status: keyof typeof TONE }) {
  const t = useTranslations("projectStatus");
  return <StatusChip tone={TONE[status]}>{t(status)}</StatusChip>;
}

const CO_TONE = {
  DRAFT: "neutral",
  PENDING_CLIENT: "warning",
  APPROVED: "success",
  REJECTED: "danger",
  CANCELLED: "neutral",
} as const;

export function ChangeOrderStatusChip({ status }: { status: string }) {
  const t = useTranslations("changeOrders.status");
  return <StatusChip tone={CO_TONE[status as keyof typeof CO_TONE] ?? "neutral"}>{t(status)}</StatusChip>;
}

const MV_TONE = { POSTED: "success", PENDING_APPROVAL: "warning", REJECTED: "danger" } as const;

export function MovementStatusChip({ status }: { status: string }) {
  const t = useTranslations("stock.statuses");
  return <StatusChip tone={MV_TONE[status as keyof typeof MV_TONE] ?? "neutral"}>{t(status)}</StatusChip>;
}
