import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/trust/empty-state";
import { PageHeader } from "@/components/trust/page-header";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Card } from "@/components/ui/skeleton";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { inventoryOverview } from "@/modules/inventory/repo";

export const generateMetadata = titleFrom("inventory", "title");

export default async function InventoryPage() {
  const ctx = await requirePermission("inventory.view");
  const t = await getTranslations("inventory");
  const ts = await getTranslations("projectStatus");
  const stores = await inventoryOverview(ctx);
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <Card className="overflow-hidden p-0 md:p-0">
        {stores.length === 0 ? (
          <EmptyState title={t("empty")} />
        ) : (
          <Table caption={t("title")}>
            <THead>
              <tr>
                <Th>{t("store")}</Th>
                <Th>{t("project")}</Th>
                <Th numeric>{t("materials")}</Th>
                <Th numeric>{t("pendingVariances")}</Th>
                <Th numeric>{t("pendingTransfers")}</Th>
              </tr>
            </THead>
            <TBody>
              {stores.map((s) => (
                <Tr key={s.storeId}>
                  <Td>
                    <Link href={`/projects/${s.project.id}/store`} className="font-medium text-ink-900 hover:underline">
                      {s.name}
                    </Link>
                  </Td>
                  <Td>
                    <bdi dir="ltr">{s.project.code}</bdi> · {s.project.name}{" "}
                    <StatusChip tone={s.project.status === "ACTIVE" ? "success" : "neutral"}>
                      {ts(s.project.status)}
                    </StatusChip>
                  </Td>
                  <Td numeric className="tabular">
                    {s.materials}
                  </Td>
                  <Td numeric className={s.pendingVariances ? "text-warning-700 tabular" : "tabular"}>
                    {s.pendingVariances ? (
                      <Link href="/approvals" className="underline">
                        {s.pendingVariances}
                      </Link>
                    ) : (
                      0
                    )}
                  </Td>
                  <Td numeric className={s.pendingTransfers ? "text-warning-700 tabular" : "tabular"}>
                    {s.pendingTransfers ? (
                      <Link href={`/projects/${s.project.id}/store`} className="underline">
                        {s.pendingTransfers}
                      </Link>
                    ) : (
                      0
                    )}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
