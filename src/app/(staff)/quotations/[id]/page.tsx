import { notFound } from "next/navigation";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { QuotationEditor } from "@/modules/quotations/components/quotation-editor";
import { getQuotation, listServices } from "@/modules/quotations/repo";

export const generateMetadata = titleFrom("quotations", "editorTitle");

export default async function QuotationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ replaces?: string }>;
}) {
  const ctx = await requirePermission("quotation.manage");
  const { id } = await params;
  const { replaces } = await searchParams;
  const q = await getQuotation(ctx, id);
  if (!q) notFound();
  const services = await listServices(ctx);
  return (
    <QuotationEditor
      initial={q}
      services={services.map((s) => ({
        id: s.id,
        nameAr: s.nameAr,
        defaultPrice: s.defaultPrice,
        isFree: s.isFree,
        basis: s.basis,
      }))}
      replacesId={replaces ?? null}
      canInvoice={can(ctx, "finance.view")}
    />
  );
}
