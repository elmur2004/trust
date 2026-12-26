import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { ItemsScreen } from "@/modules/catalog/components/items-screen";
import { listCategories, listItems, listRegions, listSuppliers, listUnits } from "@/modules/catalog/repo";
import { itemFilter } from "@/modules/catalog/schema";

export const generateMetadata = titleFrom("catalog", "tabs.items");

export default async function ItemsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await requirePermission("catalog.view");
  const f = itemFilter.parse(await searchParams);
  const [page, categories, suppliers, units, regions] = await Promise.all([
    listItems(ctx, f),
    listCategories(ctx, { includeArchived: true, includeArchivedItems: f.archived }),
    listSuppliers(ctx, { includeArchived: true }),
    listUnits(ctx, { includeArchived: true }),
    listRegions(ctx),
  ]);
  return (
    <ItemsScreen
      page={page}
      filter={{ categoryId: f.categoryId ?? null, regionId: f.regionId ?? null, page: f.page }}
      categories={categories}
      suppliers={suppliers.map((s) => ({ id: s.id, name: s.name, isActive: s.isActive }))}
      units={units.map((u) => ({ id: u.id, nameAr: u.nameAr, code: u.code, isActive: u.isActive }))}
      regions={regions.map((r) => ({ id: r.id, nameAr: r.nameAr }))}
      canEdit={can(ctx, "catalog.edit")}
    />
  );
}
