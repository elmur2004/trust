import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { EmptyState } from "@/components/trust/empty-state";
import { PageHeader } from "@/components/trust/page-header";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { MonthParam } from "@/components/trust/url-filters";
import { Card } from "@/components/ui/skeleton";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { todayCairo } from "@/lib/time";
import { monthReport } from "@/modules/reports/repo";

export const generateMetadata = titleFrom("reports.monthReport", "title");

/** Month report per site engineer (docs/modules/07 "Month report per engineer"). */
export default async function MonthReportPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const ctx = await requirePermission("report.review");
  const t = await getTranslations("reports.monthReport");
  const tc = await getTranslations("common");
  const { month } = z
    .object({
      month: z
        .string()
        .regex(/^\d{4}-\d{2}$/)
        .optional(),
    })
    .parse(await searchParams);
  const m = month ?? todayCairo().slice(0, 7);
  const r = await monthReport(ctx, m);
  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("hint")}
        actions={<MonthParam value={m} prevLabel={tc("prevMonth")} nextLabel={tc("nextMonth")} />}
      />
      <Card className="overflow-clip p-0 md:p-0">
        {r.rows.length === 0 ? (
          <EmptyState title={t("empty")} />
        ) : (
          <Table caption={t("title")}>
            <THead>
              <tr>
                <Th pin rowSpan={2}>
                  {t("engineer")}
                </Th>
                <Th numeric rowSpan={2}>
                  {t("worked")}
                </Th>
                <Th numeric rowSpan={2}>
                  {t("onTime")}
                </Th>
                <Th numeric rowSpan={2}>
                  {t("late")}
                </Th>
                <Th numeric rowSpan={2}>
                  {t("absent")}
                </Th>
                <Th colSpan={5}>{t("reports")}</Th>
                <Th colSpan={3}>{t("pings")}</Th>
                <Th numeric rowSpan={2}>
                  {t("confirmed")}
                </Th>
              </tr>
              <tr>
                <Th numeric>{t("handedIn")}</Th>
                <Th numeric>{t("accepted")}</Th>
                <Th numeric>{t("rejected")}</Th>
                <Th numeric>{t("missing")}</Th>
                <Th numeric>{t("waiting")}</Th>
                <Th numeric>{t("pingOk")}</Th>
                <Th numeric>{t("pingLate")}</Th>
                <Th numeric>{t("pingMissed")}</Th>
              </tr>
            </THead>
            <TBody>
              {r.rows.map((x) => (
                <Tr key={x.userId}>
                  <Td pin className="font-medium text-ink-900">
                    {x.name}
                  </Td>
                  <Td numeric>{x.worked}</Td>
                  <Td numeric>{x.onTime}</Td>
                  <Td numeric>{x.late}</Td>
                  <Td numeric>{x.absent}</Td>
                  <Td numeric>{x.reports.handedIn}</Td>
                  <Td numeric>{x.reports.accepted}</Td>
                  <Td numeric>{x.reports.rejected}</Td>
                  <Td numeric>{x.reports.missing}</Td>
                  <Td numeric>{x.reports.submitted}</Td>
                  <Td numeric>{x.pings.ok}</Td>
                  <Td numeric>{x.pings.late}</Td>
                  <Td numeric>{x.pings.missed}</Td>
                  <Td numeric>{x.confirmedExceptions}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <dl className="mt-3 space-y-1 text-sm text-ink-500">
        {(["handedIn", "accepted", "rejected", "missing", "waiting"] as const).map((k) => (
          <div key={k} className="flex gap-1">
            <dt className="font-medium text-ink-700">{t(k)}:</dt>
            <dd>{t(`legend.${k}`)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
