/**
 * Catalog reads. Staff-only data (costs, labour, contractors): every function asserts catalog.view; nothing here
 * ever feeds a portal DTO. Costs come from resolve.ts in batches (no N+1).
 */
import "server-only";
import { normalizeArabic } from "@/lib/arabic";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { dateOnly, todayCairo } from "@/lib/time";
import { costKey, resolveItemCosts } from "./resolve";
import type { ItemFilter } from "./schema";
import { costDto, type CostDto } from "./dto";

const viewer = (ctx: Ctx) => assertCan(ctx, "catalog.view");
export const PAGE_SIZE = 50;

/** Every word must appear in the normalised search key (pg_trgm GIN index serves each `contains`). */
export const searchWhere = (q: string | undefined) => {
  const words = q ? normalizeArabic(q).split(" ").filter(Boolean).slice(0, 8) : [];
  return words.length ? { AND: words.map((w) => ({ searchKey: { contains: w } })) } : {};
};

// ───────────── lookups ─────────────

export async function listUnits(ctx: Ctx, opts: { includeArchived?: boolean } = {}) {
  viewer(ctx);
  return db.unit.findMany({
    where: opts.includeArchived ? {} : { isActive: true },
    orderBy: { nameAr: "asc" },
    select: {
      id: true,
      code: true,
      nameAr: true,
      nameEn: true,
      isActive: true,
      _count: { select: { materials: true, catalogItems: true } },
    },
  });
}

export async function listRegions(ctx: Ctx, opts: { includeArchived?: boolean } = {}) {
  viewer(ctx);
  return db.region.findMany({
    where: opts.includeArchived ? {} : { isActive: true },
    orderBy: { nameAr: "asc" },
    select: {
      id: true,
      nameAr: true,
      nameEn: true,
      isActive: true,
      _count: { select: { projects: true, clients: true } },
    },
  });
}

export async function listSuppliers(ctx: Ctx, opts: { q?: string; includeArchived?: boolean } = {}) {
  viewer(ctx);
  return db.supplier.findMany({
    where: { ...(opts.includeArchived ? {} : { isActive: true }), ...searchWhere(opts.q) },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      phone: true,
      category: true,
      notes: true,
      isActive: true,
      _count: { select: { catalogItems: true, materialPrices: true } },
    },
  });
}

export async function listContractors(
  ctx: Ctx,
  opts: { q?: string; regionId?: string; includeArchived?: boolean } = {},
) {
  viewer(ctx);
  return db.contractor.findMany({
    where: {
      ...(opts.includeArchived ? {} : { isActive: true }),
      ...searchWhere(opts.q),
      ...(opts.regionId ? { regions: { some: { regionId: opts.regionId } } } : {}),
    },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      phone: true,
      trades: true,
      rating: true,
      notes: true,
      isActive: true,
      regions: { select: { regionId: true } },
      _count: { select: { laborRates: true } },
    },
  });
}

export type CategoryNode = {
  id: string;
  nameAr: string;
  nameEn: string | null;
  parentId: string | null;
  sortOrder: number;
  isActive: boolean;
  itemCount: number;
};

export async function listCategories(ctx: Ctx, opts: { includeArchived?: boolean } = {}): Promise<CategoryNode[]> {
  viewer(ctx);
  const rows = await db.itemCategory.findMany({
    where: opts.includeArchived ? {} : { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { nameAr: "asc" }],
    select: {
      id: true,
      nameAr: true,
      nameEn: true,
      parentId: true,
      sortOrder: true,
      isActive: true,
      _count: { select: { items: true } },
    },
  });
  return rows.map(({ _count, ...r }) => ({ ...r, itemCount: _count.items }));
}

// ───────────── materials ─────────────

export interface MaterialRow {
  id: string;
  code: string | null;
  nameAr: string;
  nameEn: string | null;
  baseUnit: { id: string; code: string; nameAr: string };
  purchaseUnitId: string | null;
  defaultWastePct: string;
  isActive: boolean;
  conversions: { fromUnitId: string; factor: string }[];
  /** Current price per region id ("" = global), base unit. */
  current: Record<string, { price: string; supplierName: string | null; effectiveFrom: string } | undefined>;
  /** Last 12 global-or-any price points (oldest → newest) for the sparkline. */
  history: { date: string; price: string; regionId: string | null }[];
  usedIn: number;
}

export async function listMaterials(
  ctx: Ctx,
  opts: { q?: string; includeArchived?: boolean } = {},
): Promise<MaterialRow[]> {
  viewer(ctx);
  const today = todayCairo();
  const mats = await db.material.findMany({
    where: { ...(opts.includeArchived ? {} : { isActive: true }), ...searchWhere(opts.q) },
    orderBy: { nameAr: "asc" },
    take: 1000,
    select: {
      id: true,
      code: true,
      nameAr: true,
      nameEn: true,
      purchaseUnitId: true,
      defaultWastePct: true,
      isActive: true,
      baseUnit: { select: { id: true, code: true, nameAr: true } },
      conversions: { select: { fromUnitId: true, factor: true } },
      prices: {
        orderBy: [{ effectiveFrom: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        select: {
          regionId: true,
          unitPrice: true,
          effectiveFrom: true,
          effectiveTo: true,
          supplier: { select: { name: true } },
        },
      },
      _count: { select: { components: true } },
    },
  });
  return mats.map((m) => {
    const current: MaterialRow["current"] = {};
    for (const p of m.prices) {
      const from = dateOnly(p.effectiveFrom);
      if (from > today || (p.effectiveTo && dateOnly(p.effectiveTo) < today)) continue;
      // ascending order → the last eligible row per region wins (newest effectiveFrom, createdAt, id)
      current[p.regionId ?? ""] = {
        price: p.unitPrice.toString(),
        supplierName: p.supplier?.name ?? null,
        effectiveFrom: from,
      };
    }
    return {
      id: m.id,
      code: m.code,
      nameAr: m.nameAr,
      nameEn: m.nameEn,
      baseUnit: m.baseUnit,
      purchaseUnitId: m.purchaseUnitId,
      defaultWastePct: m.defaultWastePct.toString(),
      isActive: m.isActive,
      conversions: m.conversions.map((c) => ({ fromUnitId: c.fromUnitId, factor: c.factor.toString() })),
      current,
      history: m.prices
        .slice(-12)
        .map((p) => ({ date: dateOnly(p.effectiveFrom), price: p.unitPrice.toString(), regionId: p.regionId })),
      usedIn: m._count.components,
    };
  });
}

export async function materialPriceHistory(ctx: Ctx, materialId: string) {
  viewer(ctx);
  const rows = await db.materialPrice.findMany({
    where: { materialId },
    orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
    take: 200,
    select: {
      id: true,
      unitPrice: true,
      effectiveFrom: true,
      source: true,
      createdAt: true,
      region: { select: { nameAr: true } },
      supplier: { select: { name: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    unitPrice: r.unitPrice.toString(),
    effectiveFrom: dateOnly(r.effectiveFrom),
    source: r.source,
    createdAt: r.createdAt.toISOString(),
    regionName: r.region?.nameAr ?? null,
    supplierName: r.supplier?.name ?? null,
  }));
}

export async function searchMaterials(ctx: Ctx, q: string, limit = 20) {
  viewer(ctx);
  return db.material.findMany({
    where: { isActive: true, ...searchWhere(q) },
    orderBy: { nameAr: "asc" },
    take: limit,
    select: {
      id: true,
      code: true,
      nameAr: true,
      defaultWastePct: true,
      baseUnit: { select: { code: true, nameAr: true } },
    },
  });
}

// ───────────── items ─────────────

export interface ItemRow {
  id: string;
  code: string | null;
  nameAr: string;
  nameEn: string | null;
  categoryId: string;
  categoryName: string;
  unit: { id: string; code: string; nameAr: string };
  supplier: { id: string; name: string } | null;
  pricingMode: "BOM_PLUS_LABOR" | "FIXED";
  isActive: boolean;
  componentCount: number;
  cost: CostDto | null;
}

function itemWhere(f: ItemFilter, categoryIds?: string[]): Prisma.CatalogItemWhereInput {
  return {
    isActive: f.archived ? false : true,
    ...searchWhere(f.q),
    ...(categoryIds ? { categoryId: { in: categoryIds } } : {}),
    ...(f.supplierId ? { supplierId: f.supplierId } : {}),
    ...(f.mode ? { pricingMode: f.mode } : {}),
  };
}

const itemSelect = {
  id: true,
  code: true,
  nameAr: true,
  nameEn: true,
  categoryId: true,
  pricingMode: true,
  isActive: true,
  category: { select: { nameAr: true } },
  unit: { select: { id: true, code: true, nameAr: true } },
  supplier: { select: { id: true, name: true } },
  _count: { select: { components: true } },
} satisfies Prisma.CatalogItemSelect;

/** One page of items with their current cost for the chosen region ("missing" filters over the whole set). */
export async function listItems(
  ctx: Ctx,
  f: ItemFilter,
): Promise<{ rows: ItemRow[]; total: number; pageSize: number }> {
  viewer(ctx);
  const regionId = f.regionId ?? null;
  const at = todayCairo();
  let categoryIds: string[] | undefined;
  if (f.categoryId) {
    const kids = await db.itemCategory.findMany({ where: { parentId: f.categoryId }, select: { id: true } });
    categoryIds = [f.categoryId, ...kids.map((k) => k.id)];
  }
  const where = itemWhere(f, categoryIds);
  const toRow = (i: Prisma.CatalogItemGetPayload<{ select: typeof itemSelect }>, cost: CostDto | null): ItemRow => ({
    id: i.id,
    code: i.code,
    nameAr: i.nameAr,
    nameEn: i.nameEn,
    categoryId: i.categoryId,
    categoryName: i.category.nameAr,
    unit: i.unit,
    supplier: i.supplier,
    pricingMode: i.pricingMode,
    isActive: i.isActive,
    componentCount: i._count.components,
    cost,
  });

  if (f.missing) {
    const all = await db.catalogItem.findMany({ where, orderBy: { nameAr: "asc" }, select: itemSelect, take: 5000 });
    const costs = await resolveItemCosts(
      db,
      all.map((i) => ({ itemId: i.id })),
      { regionId, at },
    );
    const missing = all.filter((i) => costs.get(costKey(i.id))?.missingPrice);
    const page = missing.slice((f.page - 1) * PAGE_SIZE, f.page * PAGE_SIZE);
    return {
      rows: page.map((i) => toRow(i, costDto(costs.get(costKey(i.id))))),
      total: missing.length,
      pageSize: PAGE_SIZE,
    };
  }

  const [total, page] = await Promise.all([
    db.catalogItem.count({ where }),
    db.catalogItem.findMany({
      where,
      orderBy: { nameAr: "asc" },
      skip: (f.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: itemSelect,
    }),
  ]);
  const costs = await resolveItemCosts(
    db,
    page.map((i) => ({ itemId: i.id })),
    { regionId, at },
  );
  return { rows: page.map((i) => toRow(i, costDto(costs.get(costKey(i.id))))), total, pageSize: PAGE_SIZE };
}

export async function getItem(
  ctx: Ctx,
  id: string,
  opts: { regionId?: string | null; contractorId?: string | null } = {},
) {
  viewer(ctx);
  const item = await db.catalogItem.findUnique({
    where: { id },
    select: {
      id: true,
      code: true,
      nameAr: true,
      nameEn: true,
      descriptionAr: true,
      descriptionEn: true,
      clientLabelAr: true,
      categoryId: true,
      unitId: true,
      supplierId: true,
      pricingMode: true,
      fixedUnitPrice: true,
      revision: true,
      isActive: true,
      components: {
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        select: {
          materialId: true,
          qtyPerUnit: true,
          wastePct: true,
          isOptional: true,
          material: {
            select: {
              nameAr: true,
              code: true,
              defaultWastePct: true,
              baseUnit: { select: { code: true, nameAr: true } },
            },
          },
        },
      },
      laborRates: {
        orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
        take: 100,
        select: {
          id: true,
          regionId: true,
          contractorId: true,
          unitRate: true,
          effectiveFrom: true,
          region: { select: { nameAr: true } },
          contractor: { select: { name: true } },
        },
      },
    },
  });
  if (!item) return null;
  const cost = (
    await resolveItemCosts(db, [{ itemId: id, contractorId: opts.contractorId }], {
      regionId: opts.regionId ?? null,
      at: todayCairo(),
    })
  ).get(costKey(id, opts.contractorId));
  return {
    id: item.id,
    code: item.code,
    nameAr: item.nameAr,
    nameEn: item.nameEn,
    descriptionAr: item.descriptionAr,
    descriptionEn: item.descriptionEn,
    clientLabelAr: item.clientLabelAr,
    categoryId: item.categoryId,
    unitId: item.unitId,
    supplierId: item.supplierId,
    pricingMode: item.pricingMode,
    fixedUnitPrice: item.fixedUnitPrice?.toString() ?? null,
    revision: item.revision,
    isActive: item.isActive,
    components: item.components.map((c) => ({
      materialId: c.materialId,
      materialName: c.material.nameAr,
      materialCode: c.material.code,
      unitName: c.material.baseUnit.nameAr,
      qtyPerUnit: c.qtyPerUnit.toString(),
      wastePct: c.wastePct?.toString() ?? null,
      defaultWastePct: c.material.defaultWastePct.toString(),
      isOptional: c.isOptional,
    })),
    laborRates: item.laborRates.map((r) => ({
      id: r.id,
      regionId: r.regionId,
      regionName: r.region?.nameAr ?? null,
      contractorId: r.contractorId,
      contractorName: r.contractor?.name ?? null,
      unitRate: r.unitRate.toString(),
      effectiveFrom: dateOnly(r.effectiveFrom),
    })),
    cost: costDto(cost),
  };
}
export type ItemDetail = NonNullable<Awaited<ReturnType<typeof getItem>>>;

/** Combobox search for the estimate builder and the BOM editor (name / code; Arabic spelling variants). */
export async function searchItems(
  ctx: Ctx,
  opts: { q: string; categoryId?: string; supplierId?: string; limit?: number },
) {
  viewer(ctx);
  return db.catalogItem.findMany({
    where: {
      isActive: true,
      ...searchWhere(opts.q),
      ...(opts.categoryId ? { categoryId: opts.categoryId } : {}),
      ...(opts.supplierId ? { supplierId: opts.supplierId } : {}),
    },
    orderBy: { nameAr: "asc" },
    take: opts.limit ?? 20,
    select: {
      id: true,
      code: true,
      nameAr: true,
      pricingMode: true,
      categoryId: true,
      unit: { select: { code: true, nameAr: true } },
      supplier: { select: { name: true } },
    },
  });
}

/** Contractors for a line: those serving the region first, then those with a rate for the item. */
export async function contractorsFor(ctx: Ctx, opts: { itemId: string; regionId: string | null }) {
  viewer(ctx);
  const rows = await db.contractor.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      trades: true,
      regions: { select: { regionId: true } },
      laborRates: { where: { itemId: opts.itemId }, select: { id: true }, take: 1 },
    },
  });
  return rows
    .map((c) => ({
      id: c.id,
      name: c.name,
      trades: c.trades,
      servesRegion: !!opts.regionId && c.regions.some((r) => r.regionId === opts.regionId),
      hasRate: c.laborRates.length > 0,
    }))
    .sort((a, b) => Number(b.hasRate) - Number(a.hasRate) || Number(b.servesRegion) - Number(a.servesRegion));
}

// ───────────── labour matrix ─────────────

export async function laborMatrix(ctx: Ctx, opts: { q?: string; categoryId?: string }) {
  viewer(ctx);
  const today = todayCairo();
  const items = await db.catalogItem.findMany({
    where: {
      isActive: true,
      pricingMode: "BOM_PLUS_LABOR",
      ...searchWhere(opts.q),
      ...(opts.categoryId ? { categoryId: opts.categoryId } : {}),
    },
    orderBy: { nameAr: "asc" },
    take: 300,
    select: {
      id: true,
      code: true,
      nameAr: true,
      unit: { select: { nameAr: true } },
      laborRates: {
        orderBy: [{ effectiveFrom: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        select: { regionId: true, contractorId: true, unitRate: true, effectiveFrom: true, effectiveTo: true },
      },
    },
  });
  return items.map((i) => {
    const defaults: Record<string, string> = {};
    let overrides = 0;
    for (const r of i.laborRates) {
      const from = dateOnly(r.effectiveFrom);
      if (from > today || (r.effectiveTo && dateOnly(r.effectiveTo) < today)) continue;
      if (r.contractorId) {
        overrides++;
        continue;
      }
      defaults[r.regionId ?? ""] = r.unitRate.toString();
    }
    return { id: i.id, code: i.code, nameAr: i.nameAr, unitName: i.unit.nameAr, defaults, overrides };
  });
}
