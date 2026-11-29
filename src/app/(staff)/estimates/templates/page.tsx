import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { TemplatesScreen } from "@/modules/estimates/components/templates-screen";
import { listTemplates } from "@/modules/estimates/repo";

export const generateMetadata = titleFrom("estimates", "templates.title");

export default async function TemplatesPage() {
  const ctx = await requirePermission("estimate.view");
  const t = await getTranslations("estimates.templates");
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <TemplatesScreen templates={await listTemplates(ctx)} canEdit={can(ctx, "estimate.edit")} />
    </>
  );
}
