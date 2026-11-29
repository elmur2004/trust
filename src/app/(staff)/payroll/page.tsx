import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/trust/empty-state";
import { MoneyText } from "@/components/trust/money-text";
import { PageHeader } from "@/components/trust/page-header";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Card } from "@/components/ui/skeleton";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { todayCairo } from "@/lib/time";
import { NewRunButton, RUN_TONE } from "@/modules/payroll/components/run";
import { listRuns } from "@/modules/payroll/repo";

export const generateMetadata = titleFrom("payroll", "title");

export default async function PayrollPage() {
  const ctx = await requirePermission("payroll.view");
  const t = await getTranslations("payroll");
  const runs = await listRuns(ctx);
  const today = todayCairo();
  // default: the month that just ended
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          can(ctx, "payroll.prepare") ? (
            <NewRunButton defaultYear={m === 1 ? y - 1 : y} defaultMonth={m === 1 ? 12 : m - 1} />
          ) : null
        }
      />
      <Card className="overflow-x-auto p-0 md:p-0">
        {runs.length === 0 ? (
          <EmptyState title={t("empty")} />
        ) : (
          <Table caption={t("title")}>
            <THead>
              <tr>
                <Th>{t("month")}</Th>
                <Th>{t("employee")}</Th>
                <Th numeric>{t("earnings")}</Th>
                <Th numeric>{t("deductions")}</Th>
                <Th numeric>{t("net")}</Th>
                <Th>
                  <span className="sr-only">{t("steps.compute")}</span>
                </Th>
              </tr>
            </THead>
            <TBody>
              {runs.map((r) => (
                <Tr key={r.id}>
                  <Td>
                    <Link href={`/payroll/${r.id}`} className="font-medium text-ink-900 hover:underline">
                      {t("runTitle", { month: r.month, year: r.year })}
                    </Link>
                  </Td>
                  <Td>{t("employees", { n: r.payslips })}</Td>
                  <Td numeric>
                    <MoneyText value={r.earnings} />
                  </Td>
                  <Td numeric>
                    <MoneyText value={r.deductions} />
                  </Td>
                  <Td numeric>
                    <MoneyText value={r.net} />
                  </Td>
                  <Td>
                    <StatusChip tone={RUN_TONE[r.status] ?? "neutral"}>{t(`statuses.${r.status}`)}</StatusChip>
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
