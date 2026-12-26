import { ExportButton } from "@/components/shells/export-button";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { DateText } from "@/components/trust/date-text";
import { MoneyText } from "@/components/trust/money-text";
import { PageHeader } from "@/components/trust/page-header";
import { Card } from "@/components/ui/skeleton";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { CustodySheet } from "@/modules/custody/components/staff-custody";
import { custodyAccountSheet } from "@/modules/custody/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "custodyAccount");

const SETTLEMENT_COLUMNS = ["opening", "advances", "spends", "returns", "closing"] as const;

export default async function CustodyAccountPage({ params }: { params: Promise<{ employeeId: string }> }) {
  const ctx = await requirePermission("custody.view");
  const { employeeId } = await params;
  const s = await custodyAccountSheet(ctx, employeeId);
  const t = await getTranslations("custody");
  return (
    <>
      <PageHeader
        title={s.employee.fullName}
        actions={<ExportButton kind="custody" params={{ employeeId }} />}
        subtitle={
          <Link href="/custody" className="tap-area hover:underline">
            {t("title")}
          </Link>
        }
      />
      <CustodySheet
        employeeId={employeeId}
        balance={s.balance}
        pending={s.pending}
        history={s.history}
        canSettle={can(ctx, "custody.settle")}
      />
      {s.settlements.length ? (
        <Card className="mt-6 overflow-clip p-0 md:p-0">
          <h2 className="px-5 py-4 font-display text-lg text-ink-900">{t("settlements")}</h2>
          <Table stack caption={t("settlements")}>
            <THead>
              <tr>
                <Th>{t("date")}</Th>
                {SETTLEMENT_COLUMNS.map((k) => (
                  <Th key={k} numeric>
                    {t(k)}
                  </Th>
                ))}
              </tr>
            </THead>
            <TBody>
              {s.settlements.map((x) => (
                <Tr key={x.id}>
                  <Td lead className="font-medium text-ink-900">
                    <DateText value={x.at} />
                  </Td>
                  {SETTLEMENT_COLUMNS.map((k) => (
                    <Td
                      key={k}
                      numeric
                      label={t(k)}
                      className={k === "closing" ? "font-medium text-ink-900" : undefined}
                    >
                      <MoneyText value={x[k]} />
                    </Td>
                  ))}
                </Tr>
              ))}
            </TBody>
          </Table>
        </Card>
      ) : null}
    </>
  );
}
