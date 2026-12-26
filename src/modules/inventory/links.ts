/** Addresses of the site store screens: the office's project tab, or the storekeeper's field page. */
import type { Role } from "@/lib/auth/permissions";

export type SiteTab = "store" | "requests" | "movements" | "incoming";

export const siteStoreHref = (role: Role, projectId: string, tab: SiteTab) =>
  role === "STOREKEEPER" ? `/field/store?project=${projectId}&tab=${tab}` : `/projects/${projectId}/store?tab=${tab}`;

export const INVENTORY_TABS = ["stores", "requests", "transfers", "variances"] as const;
export type InventoryTab = (typeof INVENTORY_TABS)[number];

/** `?tab=` of /inventory; a stock notification without a site names the site tab ("movements", "incoming"). */
export function inventoryTab(raw: string | undefined): InventoryTab {
  if (raw === "movements") return "variances";
  if (raw === "incoming") return "transfers";
  return INVENTORY_TABS.find((t) => t === raw) ?? "stores";
}
