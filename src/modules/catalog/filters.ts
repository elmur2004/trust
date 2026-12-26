/**
 * The item filter shared by the lists, the pickers, the bulk preview and the export, so they all find the same rows.
 */
import "server-only";
import { normalizeArabic } from "@/lib/arabic";
import type { db as Db, Tx } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import type { ItemFilter } from "./schema";

const words = (q: string | undefined) => (q ? normalizeArabic(q).split(" ").filter(Boolean).slice(0, 8) : []);

/** Every word must appear in the normalised search key (pg_trgm GIN index serves each `contains`). */
export const searchWhere = (q: string | undefined) => {
  const w = words(q);
  return w.length ? { AND: w.map((x) => ({ searchKey: { contains: x } })) } : {};
};

/** Items also answer to their supplier's name (matched at query time through Supplier.searchKey). */
export const itemSearchWhere = (q: string | undefined): Prisma.CatalogItemWhereInput => {
  const w = words(q);
  return w.length
    ? { AND: w.map((x) => ({ OR: [{ searchKey: { contains: x } }, { supplier: { searchKey: { contains: x } } }] })) }
    : {};
};

/** A section and its subsections (archived ones included: their items are still shown under the section). */
export async function subtreeIds(client: Tx | typeof Db, categoryId: string) {
  const kids = await client.itemCategory.findMany({ where: { parentId: categoryId }, select: { id: true } });
  return [categoryId, ...kids.map((k) => k.id)];
}

/** `archived` = show archived items too. */
export function itemWhere(
  f: Partial<Pick<ItemFilter, "q" | "archived" | "supplierId" | "mode">>,
  categoryIds?: string[],
): Prisma.CatalogItemWhereInput {
  return {
    ...(f.archived ? {} : { isActive: true }),
    ...itemSearchWhere(f.q),
    ...(categoryIds ? { categoryId: { in: categoryIds } } : {}),
    ...(f.supplierId ? { supplierId: f.supplierId } : {}),
    ...(f.mode ? { pricingMode: f.mode } : {}),
  };
}
