import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { LaborScreen } from "@/modules/catalog/components/labor-screen";
import { laborMatrix, listCategories, listRegions } from "@/modules/catalog/repo";

export const generateMetadata = titleFrom("catalog", "tabs.labor");

export default async function LaborPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; categoryId?: string }>;
}) {
  const ctx = await requirePermission("catalog.view");
  const { q, categoryId } = await searchParams;
  const [rows, regions, categories] = await Promise.all([
    laborMatrix(ctx, { q, categoryId }),
    listRegions(ctx),
    listCategories(ctx),
  ]);
  return (
    <LaborScreen
      rows={rows}
      regions={regions.map((r) => ({ id: r.id, nameAr: r.nameAr }))}
      categories={categories.map((c) => ({ id: c.id, nameAr: c.parentId ? `— ${c.nameAr}` : c.nameAr }))}
      canEdit={can(ctx, "catalog.edit")}
    />
  );
}
