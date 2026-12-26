import { getTranslations } from "next-intl/server";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { CrudScreen } from "@/modules/catalog/components/crud-screen";
import { listCategories } from "@/modules/catalog/repo";

export const generateMetadata = titleFrom("catalog", "tabs.categories");

export default async function CategoriesPage() {
  const ctx = await requirePermission("catalog.view");
  const t = await getTranslations("catalog");
  const all = await listCategories(ctx, { includeArchived: true });
  const tops = all.filter((c) => !c.parentId);
  // tree order: each section followed by its subsections
  const ordered = tops.flatMap((top) => [top, ...all.filter((c) => c.parentId === top.id)]);
  return (
    <CrudScreen
      kind="category"
      canEdit={can(ctx, "catalog.edit")}
      labels={{
        title: t("tabs.categories"),
        new: t("categories.new"),
        empty: t("categories.empty"),
        saved: t("categories.saved"),
      }}
      columns={[
        { label: t("nameAr") },
        { label: t("categories.parent") },
        { label: t("tabs.items"), numeric: true },
        { label: t("categories.sortOrder"), numeric: true },
      ]}
      defaults={{ sortOrder: 0, parentId: "" }}
      fields={[
        { name: "nameAr", label: t("nameAr"), type: "text", required: true },
        { name: "nameEn", label: t("nameEn"), type: "text", ltr: true },
        {
          name: "parentId",
          label: t("categories.parent"),
          type: "select",
          emptyLabel: t("categories.top"),
          options: tops.map((c) => ({ value: c.id, label: c.nameAr })),
        },
        { name: "sortOrder", label: t("categories.sortOrder"), type: "int", min: 0, max: 10000 },
      ]}
      rows={ordered.map((c) => ({
        id: c.id,
        active: c.isActive,
        name: c.nameAr,
        indent: !!c.parentId,
        cells: [
          c.nameAr,
          c.parentId ? (all.find((p) => p.id === c.parentId)?.nameAr ?? null) : null,
          String(c.itemCount),
          String(c.sortOrder),
        ],
        form: { nameAr: c.nameAr, nameEn: c.nameEn ?? "", parentId: c.parentId ?? "", sortOrder: c.sortOrder },
      }))}
    />
  );
}
