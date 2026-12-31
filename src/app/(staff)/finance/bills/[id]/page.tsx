import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { DomainError } from "@/lib/errors";
import { titleFrom } from "@/lib/i18n/metadata";
import { BillView } from "@/modules/inventory/bills/components/bill-view";
import { VoidBillButton } from "@/modules/inventory/bills/components/void-bill";
import { billDetail } from "@/modules/inventory/bills/repo";

export const generateMetadata = titleFrom("supplierBills.bill", "one");

export default async function BillPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("finance.view");
  const t = await getTranslations("supplierBills");
  const bill = await billDetail(ctx, (await params).id).catch((e: unknown) => {
    if (e instanceof DomainError && e.status === 404) notFound();
    throw e;
  });
  const manage = can(ctx, "finance.manage");
  const name = bill.number ? `${bill.supplier.name} — ${bill.number}` : bill.supplier.name;
  return (
    <>
      <PageHeader
        title={t(bill.credit ? "creditNote.billOf" : "bill.billOf", { supplier: bill.supplier.name })}
        actions={
          manage && !bill.voided ? <VoidBillButton billId={bill.id} credit={bill.credit} name={name} size="md" /> : null
        }
      />
      <BillView bill={bill} canManage={manage} />
    </>
  );
}
