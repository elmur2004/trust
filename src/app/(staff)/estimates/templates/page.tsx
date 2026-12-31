import { FileSpreadsheet } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { PageHeader } from "@/components/trust/page-header";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { TemplatesScreen } from "@/modules/estimates/components/templates-screen";
import { listTemplates } from "@/modules/estimates/repo";

export const generateMetadata = titleFrom("estimates", "templates.title");

export default async function TemplatesPage() {
  const ctx = await requirePermission("estimate.view");
  const t = await getTranslations("estimates.templates");
  const canEdit = can(ctx, "estimate.edit");
  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          canEdit ? (
            <Button asChild variant="secondary">
              <Link href="/estimates/import">
                <FileSpreadsheet aria-hidden />
                {t("fromExcel")}
              </Link>
            </Button>
          ) : null
        }
      />
      <TemplatesScreen templates={await listTemplates(ctx)} canEdit={canEdit} />
    </>
  );
}
