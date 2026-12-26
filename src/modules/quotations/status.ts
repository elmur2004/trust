/**
 * The status a person sees. "Paid" and "part paid" are never stored: they are read from the invoice the quotation was
 * turned into (the quotation itself stays INVOICED).
 */
export const DISPLAY_STATUSES = [
  "DRAFT",
  "SENT",
  "ACCEPTED",
  "REJECTED",
  "EXPIRED",
  "INVOICED",
  "PARTIAL",
  "PAID",
  "CANCELLED",
] as const;
export type DisplayStatus = (typeof DISPLAY_STATUSES)[number];

export function displayStatus(status: string, invoices: { status: string }[]): DisplayStatus {
  if (status === "INVOICED") {
    if (invoices.some((i) => i.status === "PAID")) return "PAID";
    if (invoices.some((i) => i.status === "PARTIALLY_PAID")) return "PARTIAL";
  }
  return status as DisplayStatus;
}

export const STATUS_TONE: Record<DisplayStatus, "neutral" | "gold" | "success" | "danger" | "info" | "warning"> = {
  DRAFT: "neutral",
  SENT: "gold",
  ACCEPTED: "success",
  REJECTED: "danger",
  EXPIRED: "neutral",
  INVOICED: "info",
  PARTIAL: "warning",
  PAID: "success",
  CANCELLED: "neutral",
};
