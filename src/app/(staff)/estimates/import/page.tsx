import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { listRegions } from "@/modules/catalog/repo";
import { ImportScreen } from "@/modules/estimates/components/import-screen";
import { listTemplates } from "@/modules/estimates/repo";

export const generateMetadata = titleFrom("estimates", "import.title");

export default async function ImportEstimatePage({ searchParams }: { searchParams: Promise<{ as?: string }> }) {
  const ctx = await requirePermission("estimate.edit");
  const t = await getTranslations("estimates.import");
  const [regions, templates] = await Promise.all([listRegions(ctx), listTemplates(ctx)]);
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <ImportScreen
        regions={regions.map((r) => ({ id: r.id, nameAr: r.nameAr }))}
        templates={templates.map((x) => ({ id: x.id, title: x.title }))}
        canCreateClient={can(ctx, "client.manage")}
        initialTarget={(await searchParams).as === "estimate" ? "ESTIMATE" : "TEMPLATE"}
      />
    </>
  );
}
