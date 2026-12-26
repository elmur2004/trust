import { getTranslations } from "next-intl/server";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { CrudScreen } from "@/modules/catalog/components/crud-screen";
import { listRegions } from "@/modules/catalog/repo";

export const generateMetadata = titleFrom("catalog", "tabs.regions");

export default async function RegionsPage() {
  const ctx = await requirePermission("catalog.view");
  const t = await getTranslations("catalog");
  const rows = await listRegions(ctx, { includeArchived: true });
  return (
    <CrudScreen
      kind="region"
      canEdit={can(ctx, "catalog.edit")}
      labels={{ title: t("tabs.regions"), new: t("regions.new"), empty: t("regions.empty"), saved: t("regions.saved") }}
      columns={[{ label: t("nameAr") }, { label: t("nameEn") }]}
      fields={[
        { name: "nameAr", label: t("nameAr"), type: "text", required: true },
        { name: "nameEn", label: t("nameEn"), type: "text", ltr: true },
      ]}
      rows={rows.map((r) => ({
        id: r.id,
        active: r.isActive,
        name: r.nameAr,
        cells: [r.nameAr, r.nameEn],
        form: { nameAr: r.nameAr, nameEn: r.nameEn ?? "" },
      }))}
    />
  );
}
