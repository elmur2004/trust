import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { MaterialsScreen } from "@/modules/catalog/components/materials-screen";
import { listMaterials, listRegions, listSuppliers, listUnits } from "@/modules/catalog/repo";

export const generateMetadata = titleFrom("catalog", "tabs.materials");

export default async function MaterialsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; archived?: string }>;
}) {
  const ctx = await requirePermission("catalog.view");
  const { q, archived } = await searchParams;
  const [rows, regions, suppliers, units] = await Promise.all([
    listMaterials(ctx, { q, includeArchived: archived === "true" }),
    listRegions(ctx),
    listSuppliers(ctx),
    listUnits(ctx),
  ]);
  return (
    <MaterialsScreen
      rows={rows}
      regions={regions.map((r) => ({ id: r.id, nameAr: r.nameAr }))}
      suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))}
      units={units.map((u) => ({ id: u.id, nameAr: u.nameAr }))}
      canEdit={can(ctx, "catalog.edit")}
    />
  );
}
