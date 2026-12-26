import { ExportButton } from "@/components/shells/export-button";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { InvoicesList } from "@/modules/finance/components/invoices";
import { listInvoices } from "@/modules/finance/repo";
import { z } from "zod";

export const generateMetadata = titleFrom("invoices", "title");

const filter = z.object({
  status: z.enum(["DRAFT", "ISSUED", "PARTIALLY_PAID", "PAID", "VOID"]).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
});

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await requirePermission("finance.view");
  const t = await getTranslations("invoices");
  const f = filter.parse(await searchParams);
  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={<ExportButton kind="invoices" params={{ status: f.status }} />}
      />
      <InvoicesList page={await listInvoices(ctx, f)} pageNo={f.page} />
    </>
  );
}
