import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { listRegions } from "@/modules/catalog/repo";
import { EstimatesList } from "@/modules/estimates/components/estimates-list";
import { clientOptions, listEstimates, listTemplates } from "@/modules/estimates/repo";
import { listFilter } from "@/modules/estimates/schema";

export const generateMetadata = titleFrom("estimates", "list.title");

export default async function EstimatesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await requirePermission("estimate.view");
  const t = await getTranslations("estimates");
  const sp = await searchParams;
  const f = listFilter.parse(sp);
  const canEdit = can(ctx, "estimate.edit");
  const [page, templates, regions] = await Promise.all([
    listEstimates(ctx, f),
    listTemplates(ctx),
    canEdit && can(ctx, "catalog.view") ? listRegions(ctx) : Promise.resolve([]),
  ]);
  const prefill = sp.client ? (await clientOptions(ctx)).find((c) => c.id === sp.client) : undefined;
  const initialClient = prefill ? { id: prefill.id, label: prefill.name, hint: prefill.code } : undefined;
  return (
    <>
      <PageHeader title={t("list.title")} subtitle={t("list.subtitle")} />
      <EstimatesList
        page={page}
        pageNo={f.page}
        regions={regions.map((r) => ({ id: r.id, nameAr: r.nameAr }))}
        templates={templates.map((x) => ({ id: x.id, title: x.title }))}
        canEdit={canEdit}
        openNew={sp.new ? { templateId: sp.template, client: initialClient } : undefined}
      />
    </>
  );
}
