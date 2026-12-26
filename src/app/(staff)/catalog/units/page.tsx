import { getTranslations } from "next-intl/server";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { CrudScreen } from "@/modules/catalog/components/crud-screen";
import { listUnits } from "@/modules/catalog/repo";

export const generateMetadata = titleFrom("catalog", "tabs.units");

export default async function UnitsPage() {
  const ctx = await requirePermission("catalog.view");
  const t = await getTranslations("catalog");
  const rows = await listUnits(ctx, { includeArchived: true });
  return (
    <CrudScreen
      kind="unit"
      canEdit={can(ctx, "catalog.edit")}
      labels={{ title: t("tabs.units"), new: t("units.new"), empty: t("units.empty"), saved: t("units.saved") }}
      columns={[
        { label: t("nameAr") },
        { label: t("nameEn") },
        { label: t("code"), ltr: true },
        { label: t("tabs.items"), numeric: true },
      ]}
      fields={[
        { name: "nameAr", label: t("nameAr"), type: "text", required: true },
        { name: "nameEn", label: t("nameEn"), type: "text", required: true, ltr: true },
        { name: "code", label: t("code"), type: "text", required: true, ltr: true, hint: t("units.codeHint") },
      ]}
      rows={rows.map((u) => ({
        id: u.id,
        active: u.isActive,
        name: u.nameAr,
        cells: [u.nameAr, u.nameEn, u.code, String(u._count.materials + u._count.catalogItems)],
        form: { nameAr: u.nameAr, nameEn: u.nameEn, code: u.code },
      }))}
    />
  );
}
