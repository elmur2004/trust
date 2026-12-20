import { getTranslations } from "next-intl/server";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { CrudScreen } from "@/modules/catalog/components/crud-screen";
import { listSuppliers } from "@/modules/catalog/repo";

export const generateMetadata = titleFrom("catalog", "tabs.suppliers");

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requirePermission("catalog.view");
  const t = await getTranslations();
  const { q } = await searchParams;
  const rows = await listSuppliers(ctx, { q, includeArchived: true });
  return (
    <CrudScreen
      kind="supplier"
      canEdit={can(ctx, "catalog.edit")}
      searchPlaceholder={t("catalog.suppliers.searchPlaceholder")}
      labels={{
        title: t("catalog.tabs.suppliers"),
        new: t("catalog.suppliers.new"),
        empty: t("catalog.suppliers.empty"),
        saved: t("catalog.suppliers.saved"),
      }}
      columns={[
        { label: t("common.name") },
        { label: t("catalog.suppliers.category") },
        { label: t("common.phone"), ltr: true },
        { label: t("catalog.tabs.items"), numeric: true },
      ]}
      fields={[
        { name: "name", label: t("common.name"), type: "text", required: true },
        {
          name: "category",
          label: t("catalog.suppliers.category"),
          type: "text",
          hint: t("catalog.suppliers.categoryHint"),
        },
        { name: "phone", label: t("common.phone"), type: "text", ltr: true },
        { name: "notes", label: t("common.notes"), type: "textarea" },
      ]}
      rows={rows.map((s) => ({
        id: s.id,
        active: s.isActive,
        cells: [s.name, s.category, s.phone, String(s._count.catalogItems)],
        form: { name: s.name, category: s.category ?? "", phone: s.phone ?? "", notes: s.notes ?? "" },
      }))}
    />
  );
}
