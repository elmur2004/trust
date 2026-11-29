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
import { allPositions } from "@/modules/finance/position";

export const generateMetadata = titleFrom("positions", "title");

/** Collected vs. spent per project, negative positions first. */
export default async function PositionsPage() {
  await requirePermission("finance.view");
  const t = await getTranslations("positions");
  const rows = (await allPositions()).sort((a, b) => Number(a.position) - Number(b.position));
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <Card className="overflow-x-auto p-0 md:p-0">
        {rows.length === 0 ? (
          <EmptyState title={t("empty")} />
        ) : (
          <Table caption={t("title")}>
            <THead>
              <tr>
                <Th>{t("project")}</Th>
                <Th numeric>{t("collected")}</Th>
                <Th numeric>{t("spent")}</Th>
                <Th numeric>{t("position")}</Th>
                <Th>
                  <span className="sr-only">{t("status")}</span>
                </Th>
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td>
                    <Link href={`/projects/${r.id}/finance`} className="font-medium text-ink-900 hover:underline">
                      {r.name}
                    </Link>
                    <p className="text-xs text-ink-500">
                      <bdi dir="ltr">{r.code}</bdi>
                    </p>
                  </Td>
                  <Td numeric>
                    <MoneyText value={r.collected} />
                  </Td>
                  <Td numeric>
                    <MoneyText value={r.spent} />
                  </Td>
                  <Td numeric className={Number(r.position) < 0 ? "text-danger-600" : ""}>
                    <MoneyText value={r.position} />
                  </Td>
                  <Td>
                    <span className="flex gap-1">
                      {r.locked ? <StatusChip tone="danger">{t("locked")}</StatusChip> : null}
                      {r.suggestions ? (
                        <StatusChip tone="warning">
                          {t("suggestions")} {r.suggestions}
                        </StatusChip>
                      ) : null}
                    </span>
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
