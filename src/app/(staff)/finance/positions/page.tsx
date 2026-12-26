import { ExportButton } from "@/components/shells/export-button";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/trust/empty-state";
import { MoneyText } from "@/components/trust/money-text";
import { PageHeader } from "@/components/trust/page-header";
import { StatusChip } from "@/components/trust/status-chip";
import { RowLink, Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Card } from "@/components/ui/skeleton";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { PositionTrend } from "@/modules/finance/components/position-trend";
import { allPositions, positionTrend } from "@/modules/finance/position";

export const generateMetadata = titleFrom("positions", "title");

/** Collected vs. spent per project, negative positions first. */
export default async function PositionsPage() {
  await requirePermission("finance.view");
  const t = await getTranslations("positions");
  const rows = (await allPositions()).sort((a, b) => Number(a.position) - Number(b.position));
  const trend = await positionTrend();
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} actions={<ExportButton kind="positions" />} />
      <Card className="mb-4">
        <PositionTrend data={trend} />
      </Card>
      <Card className="overflow-clip p-0 md:p-0">
        {rows.length === 0 ? (
          <EmptyState title={t("empty")} />
        ) : (
          <Table stack caption={t("title")}>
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
                  <Td lead>
                    <RowLink href={`/projects/${r.id}/finance`}>{r.name}</RowLink>
                    <p className="text-xs text-ink-500">
                      <bdi dir="ltr">{r.code}</bdi>
                    </p>
                  </Td>
                  <Td numeric label={t("collected")}>
                    <MoneyText value={r.collected} />
                  </Td>
                  <Td numeric label={t("spent")}>
                    <MoneyText value={r.spent} />
                  </Td>
                  <Td numeric className="font-medium text-ink-900" label={t("position")}>
                    <MoneyText value={r.position} />
                  </Td>
                  <Td>
                    <span className="flex flex-wrap gap-1">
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
