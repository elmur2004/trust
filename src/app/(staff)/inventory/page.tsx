import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { buttonVariants } from "@/components/ui/button";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { InventoryOverview, type OverviewProps } from "@/modules/inventory/components/overview";
import { NewTransfer } from "@/modules/inventory/components/transfer-dialog";
import { inventoryTab } from "@/modules/inventory/links";
import {
  inventoryCounts,
  inventoryRequests,
  inventoryTransfers,
  inventoryVariances,
  PAGE_SIZE,
  STATES,
} from "@/modules/inventory/overview";
import { inventoryOverview } from "@/modules/inventory/repo";
import { transferTargets } from "@/modules/projects/repo";

export const generateMetadata = titleFrom("inventory", "title");

/** `?tab=` picks the list, `?status=` filters it; without one a list opens on what is waiting, if anything is. */
export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await requirePermission("inventory.view");
  const q = await searchParams;
  const tab = inventoryTab(q.tab);
  const page = Math.min(10_000, Math.max(1, Math.trunc(Number(q.page)) || 1));
  const t = await getTranslations("inventory");
  const transfer = can(ctx, "stock.transfer");
  const [stores, counts, targets] = await Promise.all([
    inventoryOverview(ctx),
    inventoryCounts(ctx),
    transfer ? transferTargets(ctx, "") : Promise.resolve([]),
  ]);
  const waitingStores = stores.filter((s) => s.pendingVariances + s.pendingTransfers > 0);
  const asked = (STATES[tab] as readonly string[]).find((s) => s === q.status);
  const status = asked ?? (tab !== "stores" && counts[tab].waiting > 0 ? "waiting" : "all");
  const list: OverviewProps["list"] =
    tab === "stores"
      ? { tab, rows: status === "waiting" ? waitingStores : stores }
      : tab === "requests"
        ? { tab, ...(await inventoryRequests(ctx, { status: status as (typeof STATES.requests)[number], page })) }
        : tab === "transfers"
          ? { tab, ...(await inventoryTransfers(ctx, { status: status as (typeof STATES.transfers)[number], page })) }
          : { tab, ...(await inventoryVariances(ctx, { status: status as (typeof STATES.variances)[number], page })) };
  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          <>
            {/* the storekeeper works in the field app; this is the way back to it */}
            {ctx.role === "STOREKEEPER" ? (
              <Link href="/field" className={buttonVariants({ variant: "secondary" })}>
                {t("fieldApp")}
              </Link>
            ) : null}
            {transfer ? (
              <NewTransfer
                label={t("newTransfer")}
                sources={stores.map((s) => ({ id: s.project.id, code: s.project.code, name: s.project.name }))}
                targets={targets}
              />
            ) : null}
          </>
        }
      />
      <InventoryOverview
        role={ctx.role}
        counts={{ ...counts, stores: { all: stores.length, waiting: waitingStores.length } }}
        status={status}
        page={page}
        pageSize={PAGE_SIZE}
        list={list}
      />
    </>
  );
}
