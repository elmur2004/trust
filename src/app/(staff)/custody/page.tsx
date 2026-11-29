import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/trust/empty-state";
import { MoneyText } from "@/components/trust/money-text";
import { PageHeader } from "@/components/trust/page-header";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Card } from "@/components/ui/skeleton";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { isNegativeMoney } from "@/lib/money";
import { cairoDmy } from "@/lib/time";
import { custodyOverview } from "@/modules/custody/repo";

export const generateMetadata = titleFrom("custody", "title");

/** Exception-first: employees with spends waiting for review come first. */
export default async function CustodyPage() {
  const ctx = await requirePermission("custody.view");
  const t = await getTranslations("custody");
  const rows = await custodyOverview(ctx);
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("hint")} />
      <Card className="overflow-x-auto p-0 md:p-0">
        {rows.length === 0 ? (
          <EmptyState title={t("empty")} />
        ) : (
          <Table caption={t("title")}>
            <THead>
              <tr>
                <Th>{t("employee")}</Th>
                <Th numeric>{t("balance")}</Th>
                <Th>{t("pending")}</Th>
                <Th>{t("lastSettled")}</Th>
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <Tr key={r.employeeId}>
                  <Td>
                    <Link href={`/custody/${r.employeeId}`} className="font-medium text-ink-900 hover:underline">
                      {r.name}
                    </Link>
                  </Td>
                  <Td numeric className={isNegativeMoney(r.balance) ? "text-danger-600" : ""}>
                    <MoneyText value={r.balance} />
                  </Td>
                  <Td>
                    {r.pendingCount ? (
                      <StatusChip tone="warning">
                        {t("pendingCount", { n: r.pendingCount })} · <MoneyText value={r.pendingAmount} />
                      </StatusChip>
                    ) : (
                      <span className="text-sm text-ink-500">—</span>
                    )}
                  </Td>
                  <Td>
                    {r.lastSettledAt ? (
                      <bdi dir="ltr" className="text-sm">
                        {cairoDmy(r.lastSettledAt)}
                      </bdi>
                    ) : (
                      <span className="text-sm text-ink-500">{t("never")}</span>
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
