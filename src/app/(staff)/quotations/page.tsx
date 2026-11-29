import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { QuotationsList } from "@/modules/quotations/components/quotations-list";
import { listQuotations } from "@/modules/quotations/repo";
import { listFilter } from "@/modules/quotations/schema";

export const generateMetadata = titleFrom("quotations", "title");

export default async function QuotationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await requirePermission("quotation.manage");
  const t = await getTranslations("quotations");
  const f = listFilter.parse(await searchParams);
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <QuotationsList page={await listQuotations(ctx, f)} pageNo={f.page} />
    </>
  );
}
