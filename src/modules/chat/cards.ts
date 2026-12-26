/** Where a system card opens, in the reader's own app; null when that app has no page for it. Pure and client-safe. */
import type { Role } from "@/lib/auth/permissions";
import type { PortalCardDTO } from "@/modules/portal/dto.portal";

export function cardHref(role: Role, projectId: string, type: PortalCardDTO["type"]): string | null {
  const money = type === "invoice_request" || type === "payment_received";
  if (role === "CLIENT") {
    const page = money ? "invoices" : type === "change_order" ? "estimate" : "gallery";
    return `/portal/${projectId}/${page}`;
  }
  if (role === "OWNER" || role === "MANAGER" || role === "ACCOUNTANT") {
    const page = money ? "finance" : type === "change_order" ? "change-orders" : "photos";
    return `/projects/${projectId}/${page}`;
  }
  return type === "photos_published" ? `/field/photos?projectId=${projectId}` : null;
}
