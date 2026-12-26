import { getTranslations } from "next-intl/server";
import { requirePortalCtx } from "@/lib/auth/session";
import { ClientDocuments } from "@/modules/portal/components/client-documents";
import { InvoiceList } from "@/modules/portal/components/invoice-list";
import { portalInvoices } from "@/modules/portal/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "portalInvoices");

/** The project's invoices (with PDFs) and payments, then the client's invoices that belong to no project. */
export default async function PortalProjectInvoices({ params }: { params: Promise<{ projectId: string }> }) {
  const ctx = await requirePortalCtx();
  const { projectId } = await params;
  const t = await getTranslations("portalPages");
  const { invoices, payments } = await portalInvoices(ctx, projectId);
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl text-ink-900">{t("invoicesTitle")}</h1>
      <InvoiceList invoices={invoices} payments={payments} />
      <ClientDocuments ctx={ctx} only="invoices" />
    </div>
  );
}
