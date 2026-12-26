import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { LaborScreen } from "@/modules/catalog/components/labor-screen";
import { laborMatrix, listCategories, listRegions } from "@/modules/catalog/repo";
import { pageNumber } from "@/modules/catalog/schema";

export const generateMetadata = titleFrom("catalog", "tabs.labor");

export default async function LaborPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; categoryId?: string; page?: string }>;
}) {
  const ctx = await requirePermission("catalog.view");
  const { q, categoryId, page } = await searchParams;
  const [matrix, regions, categories] = await Promise.all([
    laborMatrix(ctx, { q, categoryId, page: pageNumber(page) }),
    listRegions(ctx),
    listCategories(ctx),
  ]);
  return (
    <LaborScreen
      rows={matrix.rows}
      total={matrix.total}
      page={matrix.page}
      pageSize={matrix.pageSize}
      regions={regions.map((r) => ({ id: r.id, nameAr: r.nameAr }))}
      categories={categories.map((c) => ({ id: c.id, nameAr: c.parentId ? `— ${c.nameAr}` : c.nameAr }))}
      canEdit={can(ctx, "catalog.edit")}
    />
  );
}
