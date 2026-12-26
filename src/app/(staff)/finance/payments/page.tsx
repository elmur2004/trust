import { ExportButton } from "@/components/shells/export-button";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { Card } from "@/components/ui/skeleton";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { todayCairo } from "@/lib/time";
import { PaymentsList, RecordPaymentButton } from "@/modules/finance/components/payments";
import { listPayments } from "@/modules/finance/repo";

export const generateMetadata = titleFrom("payments", "title");

export default async function PaymentsPage() {
  const ctx = await requirePermission("finance.view");
  const t = await getTranslations("payments");
  const manage = can(ctx, "finance.manage");
  const rows = await listPayments(ctx);
  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          <>
            <ExportButton kind="payments" />
            {manage ? <RecordPaymentButton today={todayCairo()} /> : null}
          </>
        }
      />
      <Card className="p-0 md:p-0">
        <PaymentsList rows={rows} canManage={manage} />
      </Card>
    </>
  );
}
