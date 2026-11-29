import { notFound } from "next/navigation";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { InvoiceDetail } from "@/modules/finance/components/invoices";
import { getInvoice } from "@/modules/finance/repo";

export const generateMetadata = titleFrom("invoices", "detailTitle");

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("finance.view");
  const { id } = await params;
  const inv = await getInvoice(ctx, id);
  if (!inv) notFound();
  return <InvoiceDetail inv={inv} canManage={can(ctx, "finance.manage")} />;
}
