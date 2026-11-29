import { getTranslations } from "next-intl/server";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { ImportWizard } from "@/modules/catalog/components/import-wizard";

export const generateMetadata = titleFrom("catalog", "tabs.import");

export default async function ImportPage() {
  await requirePermission("catalog.edit");
  const t = await getTranslations("catalog.import");
  return (
    <>
      <p className="mb-4 text-sm text-ink-500">{t("subtitle")}</p>
      <ImportWizard />
    </>
  );
}
