import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { todayCairo } from "@/lib/time";
import { BillForm } from "@/modules/inventory/bills/components/bill-form";
import { billSuppliers, supplierReceipts } from "@/modules/inventory/bills/repo";

export const generateMetadata = titleFrom("supplierBills", "new");

export default async function NewBillPage({
  searchParams,
}: {
  searchParams: Promise<{ supplier?: string; receipt?: string }>;
}) {
  const ctx = await requirePermission("finance.manage");
  const t = await getTranslations("supplierBills");
  const p = await searchParams;
  const suppliers = await billSuppliers(ctx);
  const supplierId = suppliers.some((s) => s.id === p.supplier) ? p.supplier! : "";
  return (
    <>
      <PageHeader title={t("new")} subtitle={t("newSubtitle")} />
      <BillForm
        suppliers={suppliers}
        today={todayCairo()}
        initial={{
          supplierId,
          receipts: supplierId ? await supplierReceipts(ctx, supplierId) : [],
          picked: p.receipt ?? null,
        }}
      />
    </>
  );
}
