import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { MaterialsScreen } from "@/modules/catalog/components/materials-screen";
import { listMaterials, listRegions, listSuppliers, listUnits } from "@/modules/catalog/repo";
import { pageNumber } from "@/modules/catalog/schema";

export const generateMetadata = titleFrom("catalog", "tabs.materials");

export default async function MaterialsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; archived?: string; page?: string }>;
}) {
  const ctx = await requirePermission("catalog.view");
  const { q, archived, page } = await searchParams;
  const [list, regions, suppliers, units] = await Promise.all([
    listMaterials(ctx, { q, includeArchived: archived === "true", page: pageNumber(page) }),
    listRegions(ctx),
    listSuppliers(ctx),
    listUnits(ctx, { includeArchived: true }),
  ]);
  return (
    <MaterialsScreen
      rows={list.rows}
      total={list.total}
      page={list.page}
      pageSize={list.pageSize}
      regions={regions.map((r) => ({ id: r.id, nameAr: r.nameAr }))}
      suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))}
      units={units.map((u) => ({ id: u.id, nameAr: u.nameAr, isActive: u.isActive }))}
      canEdit={can(ctx, "catalog.edit")}
    />
  );
}
