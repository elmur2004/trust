import { getTranslations } from "next-intl/server";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { MoneyText } from "@/components/trust/money-text";
import { PageHeader } from "@/components/trust/page-header";
import { StatusChip } from "@/components/trust/status-chip";
import { RowLink, Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Card } from "@/components/ui/skeleton";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { isNegativeMoney } from "@/lib/money";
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
      <Card className="overflow-clip p-0 md:p-0">
        {rows.length === 0 ? (
          <EmptyState title={t("empty")} />
        ) : (
          <Table stack caption={t("title")}>
            <THead>
              <tr>
                <Th>{t("employee")}</Th>
                <Th numeric>{t("balance")}</Th>
                <Th numeric>{t("pending")}</Th>
                <Th>{t("lastSettled")}</Th>
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <Tr key={r.employeeId}>
                  <Td lead>
                    <RowLink href={`/custody/${r.employeeId}`}>{r.name}</RowLink>
                  </Td>
                  <Td numeric className="font-medium text-ink-900" label={t("balance")}>
                    <MoneyText value={r.balance} />
                  </Td>
                  <Td numeric label={t("pending")}>
                    {r.pendingCount ? (
                      <>
                        <MoneyText value={r.pendingAmount} className="text-warning-700" />
                        <span className="block text-xs text-ink-500">{t("pendingCount", { n: r.pendingCount })}</span>
                      </>
                    ) : (
                      <span className="text-sm text-ink-500">—</span>
                    )}
                  </Td>
                  <Td label={t("lastSettled")}>
                    {r.lastSettledAt ? (
                      <DateText value={r.lastSettledAt} />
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
