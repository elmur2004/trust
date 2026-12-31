import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { todayCairo } from "@/lib/time";
import { BillForm } from "@/modules/inventory/bills/components/bill-form";
import { billSuppliers, supplierReceipts, supplierReturns } from "@/modules/inventory/bills/repo";

type Search = Promise<{ supplier?: string; receipt?: string; credit?: string }>;

export const generateMetadata = async ({ searchParams }: { searchParams: Search }) =>
  titleFrom((await searchParams).credit ? "supplierBills.creditNote" : "supplierBills.bill", "new")();

export default async function NewBillPage({ searchParams }: { searchParams: Search }) {
  const ctx = await requirePermission("finance.manage");
  const p = await searchParams;
  const credit = p.credit === "1";
  const t = await getTranslations(credit ? "supplierBills.creditNote" : "supplierBills.bill");
  const suppliers = await billSuppliers(ctx);
  const supplierId = suppliers.some((s) => s.id === p.supplier) ? p.supplier! : "";
  return (
    <>
      <PageHeader title={t("new")} subtitle={t("newSubtitle")} />
      <BillForm
        credit={credit}
        suppliers={suppliers}
        today={todayCairo()}
        initial={{
          supplierId,
          receipts: supplierId ? await (credit ? supplierReturns : supplierReceipts)(ctx, supplierId) : [],
          picked: p.receipt ?? null,
        }}
      />
    </>
  );
}
