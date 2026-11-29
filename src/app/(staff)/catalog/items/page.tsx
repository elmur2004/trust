import { getTranslations } from "next-intl/server";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { ItemsScreen } from "@/modules/catalog/components/items-screen";
import {
  listCategories,
  listContractors,
  listItems,
  listRegions,
  listSuppliers,
  listUnits,
} from "@/modules/catalog/repo";
import { itemFilter } from "@/modules/catalog/schema";

export const generateMetadata = titleFrom("catalog", "tabs.items");

export default async function ItemsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await requirePermission("catalog.view");
  const t = await getTranslations("catalog");
  const f = itemFilter.parse(await searchParams);
  const [page, categories, suppliers, units, regions, contractors] = await Promise.all([
    listItems(ctx, f),
    listCategories(ctx),
    listSuppliers(ctx),
    listUnits(ctx),
    listRegions(ctx),
    listContractors(ctx),
  ]);
  return (
    <>
      <h1 className="sr-only">{t("items.title")}</h1>
      <ItemsScreen
        page={page}
        filter={{ categoryId: f.categoryId ?? null, regionId: f.regionId ?? null, page: f.page }}
        categories={categories}
        suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))}
        units={units.map((u) => ({ id: u.id, nameAr: u.nameAr, code: u.code }))}
        regions={regions.map((r) => ({ id: r.id, nameAr: r.nameAr }))}
        contractors={contractors.map((c) => ({ id: c.id, name: c.name, regionIds: c.regions.map((r) => r.regionId) }))}
        canEdit={can(ctx, "catalog.edit")}
      />
    </>
  );
}
