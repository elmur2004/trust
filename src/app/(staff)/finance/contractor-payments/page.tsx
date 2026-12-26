import { getTranslations } from "next-intl/server";
import { ExportButton } from "@/components/shells/export-button";
import { PageHeader } from "@/components/trust/page-header";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { ContractorPaymentsScreen } from "@/modules/inventory/bills/components/contractor-payments";
import { contractorPayments, paymentFilterOptions } from "@/modules/inventory/bills/repo";

export const generateMetadata = titleFrom("laborPayments", "title");

export default async function ContractorPaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ contractor?: string; site?: string; month?: string; page?: string }>;
}) {
  const ctx = await requirePermission("finance.view");
  const t = await getTranslations("laborPayments");
  const p = await searchParams;
  const page = Math.max(1, Number(p.page) || 1);
  const [data, choices] = await Promise.all([
    contractorPayments(ctx, { contractorId: p.contractor, projectId: p.site, month: p.month, page }),
    paymentFilterOptions(ctx),
  ]);
  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          <ExportButton
            kind="contractor-payments"
            params={{ contractor: p.contractor, site: p.site, month: p.month }}
          />
        }
      />
      <ContractorPaymentsScreen data={data} choices={choices} page={page} />
    </>
  );
}
