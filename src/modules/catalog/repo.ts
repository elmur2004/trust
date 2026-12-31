/**
 * Catalog reads. Staff-only data (costs, labour, contractors): every function asserts catalog.view; nothing here
 * ever feeds a portal DTO. Costs come from resolve.ts in batches (no N+1).
 */
import "server-only";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { D } from "@/lib/money";
import { dateOnly, todayCairo } from "@/lib/time";
import type { Measure } from "@/modules/estimates/takeoff";
import { costKey, resolveItemCosts } from "./resolve";
import type { ItemFilter } from "./schema";
import { itemSearchWhere, itemWhere, searchWhere, subtreeIds } from "./filters";
import { pickLaborRate, pickMaterialPrice, type PriceRow } from "./pricing";
import { costDto, type CostDto } from "./dto";

const viewer = (ctx: Ctx) => assertCan(ctx, "catalog.view");
export const PAGE_SIZE = 50;

/** Rows per page of the materials and labour grids. */
export const GRID_PAGE_SIZE = 100;
export { searchWhere };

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

/**
 * `itemCount` matches the list filtered by that category: a section includes its subsections, and archived items are
 * counted only when the list shows them.
 */
export async function listCategories(
  ctx: Ctx,
  opts: { includeArchived?: boolean; includeArchivedItems?: boolean } = {},
): Promise<CategoryNode[]> {
  viewer(ctx);
  const [rows, counts] = await Promise.all([
    db.itemCategory.findMany({
      orderBy: [{ sortOrder: "asc" }, { nameAr: "asc" }],
      select: { id: true, nameAr: true, nameEn: true, parentId: true, sortOrder: true, isActive: true },
    }),
    db.catalogItem.groupBy({
      by: ["categoryId"],
      where: opts.includeArchivedItems ? {} : { isActive: true },
      _count: { _all: true },
    }),
  ]);
  const own = new Map(counts.map((c) => [c.categoryId, c._count._all]));
  const total = (id: string) =>
    (own.get(id) ?? 0) + rows.filter((r) => r.parentId === id).reduce((n, r) => n + (own.get(r.id) ?? 0), 0);
  return rows.filter((r) => opts.includeArchived || r.isActive).map((r) => ({ ...r, itemCount: total(r.id) }));
}

// ───────────── materials ─────────────

export interface CurrentPrice {
  price: string;
  supplierName: string | null;
  effectiveFrom: string;
  inherited: boolean;
}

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
  /**
   * The price costing uses in each region ("" = global) today, for an item with no supplier: the region's price, else
   * the general one (`inherited`). Base unit.
   */
  current: Record<string, CurrentPrice | undefined>;
  /** Per region: the first later date on which that price changes, and to what. */
  scheduled: Record<string, { price: string; effectiveFrom: string } | undefined>;
  /** Last 12 prices up to today of one (region, supplier) series, oldest first, for the sparkline. */
  history: { date: string; price: string }[];
  usedIn: number;
}

const materialWhere = (opts: { q?: string; includeArchived?: boolean }) => ({
  ...(opts.includeArchived ? {} : { isActive: true }),
  ...searchWhere(opts.q),
});

/** Every id the materials filter finds: "select all" reaches past the page on screen. */
export async function materialIds(ctx: Ctx, opts: { q?: string; includeArchived?: boolean }) {
  viewer(ctx);
  const rows = await db.material.findMany({ where: materialWhere(opts), select: { id: true } });
  return rows.map((r) => r.id);
}

export async function listMaterials(
  ctx: Ctx,
  opts: { q?: string; includeArchived?: boolean; page?: number; pageSize?: number } = {},
): Promise<{ rows: MaterialRow[]; total: number; page: number; pageSize: number }> {
  viewer(ctx);
  const today = todayCairo();
  const page = opts.page ?? 1;
  const pageSize = opts.pageSize ?? GRID_PAGE_SIZE;
  const where = materialWhere(opts);
  const [total, mats, regions] = await Promise.all([
    db.material.count({ where }),
    db.material.findMany({
      where,
      orderBy: [{ nameAr: "asc" }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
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
            id: true,
            materialId: true,
            regionId: true,
            supplierId: true,
            unitPrice: true,
            effectiveFrom: true,
            effectiveTo: true,
            createdAt: true,
            supplier: { select: { name: true } },
          },
        },
        _count: { select: { components: true } },
      },
    }),
    db.region.findMany({ where: { isActive: true }, select: { id: true } }),
  ]);
  const rows = mats.map((m) => {
    const prices: (PriceRow & { supplierName: string | null })[] = m.prices.map((p) => ({
      ...p,
      effectiveFrom: dateOnly(p.effectiveFrom),
      effectiveTo: p.effectiveTo ? dateOnly(p.effectiveTo) : null,
      supplierName: p.supplier?.name ?? null,
    }));
    const byId = new Map(prices.map((p) => [p.id, p]));
    const current: MaterialRow["current"] = {};
    const scheduled: MaterialRow["scheduled"] = {};
    const laterDates = [...new Set(prices.map((p) => p.effectiveFrom).filter((d) => d > today))].sort();
    let trend: PriceRow | undefined;
    for (const regionId of [null, ...regions.map((r) => r.id)]) {
      const hit = pickMaterialPrice(prices, { regionId, supplierId: null, at: today });
      for (const at of laterDates) {
        const next = pickMaterialPrice(prices, { regionId, supplierId: null, at });
        if (next && (!hit || !D(next.row.unitPrice).eq(D(hit.row.unitPrice)))) {
          scheduled[regionId ?? ""] = { price: next.row.unitPrice.toString(), effectiveFrom: at };
          break;
        }
      }
      if (!hit) continue;
      trend ??= hit.row;
      const row = byId.get(hit.row.id)!;
      current[regionId ?? ""] = {
        price: row.unitPrice.toString(),
        supplierName: row.supplierName,
        effectiveFrom: row.effectiveFrom,
        inherited: regionId !== null && row.regionId === null,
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
      scheduled,
      history: prices
        .filter(
          (p) =>
            trend && p.regionId === trend.regionId && p.supplierId === trend.supplierId && p.effectiveFrom <= today,
        )
        .slice(-12)
        .map((p) => ({ date: p.effectiveFrom, price: p.unitPrice.toString() })),
      usedIn: m._count.components,
    };
  });
  return { rows, total, page, pageSize };
}

export async function materialPriceHistory(ctx: Ctx, materialId: string) {
  viewer(ctx);
  const rows = await db.materialPrice.findMany({
    where: { materialId },
    orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }, { id: "desc" }],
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

/** Names repeat: the id keeps pages from repeating or skipping a row. */
const byName: Prisma.CatalogItemOrderByWithRelationInput[] = [{ nameAr: "asc" }, { id: "asc" }];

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
    categoryIds = await subtreeIds(db, f.categoryId);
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
    const all = await db.catalogItem.findMany({ where, orderBy: byName, select: itemSelect });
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
      orderBy: byName,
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
      takeoffMeasure: true,
      takeoffRooms: true,
      takeoffFactor: true,
      bundleFrom: {
        orderBy: { child: { nameAr: "asc" } },
        select: {
          childItemId: true,
          qtyRatio: true,
          child: { select: { nameAr: true, code: true, isActive: true, unit: { select: { nameAr: true } } } },
        },
      },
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
        orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }, { id: "desc" }],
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
    // an item never names a measure sheet (CHECK catalog_item_measure): sheets belong to one estimate
    takeoff: {
      measure: item.takeoffMeasure as Measure | null,
      rooms: item.takeoffRooms,
      factor: item.takeoffFactor.toString(),
    },
    bundles: item.bundleFrom.map((b) => ({
      childItemId: b.childItemId,
      childName: b.child.nameAr,
      childCode: b.child.code,
      unitName: b.child.unit.nameAr,
      qtyRatio: b.qtyRatio.toString(),
      childActive: b.child.isActive,
    })),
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

/** Combobox search for the estimate builder and the related-items editor (name, code or supplier). */
export async function searchItems(
  ctx: Ctx,
  opts: { q: string; categoryId?: string; supplierId?: string; limit?: number },
) {
  viewer(ctx);
  return db.catalogItem.findMany({
    where: {
      isActive: true,
      ...itemSearchWhere(opts.q),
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

/**
 * Contractors to offer for an item in a region: those with their own current rate first (with the rate costing would
 * use), then the others; inside each group the ones serving the region come first. Never filters anyone out.
 */
export async function contractorsFor(ctx: Ctx, opts: { itemId: string; regionId: string | null }) {
  viewer(ctx);
  const at = todayCairo();
  const rows = await db.contractor.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      trades: true,
      regions: { select: { regionId: true } },
      laborRates: { where: { itemId: opts.itemId } },
    },
  });
  return rows
    .map((c) => {
      const hit = pickLaborRate(
        c.laborRates.map((r) => ({
          ...r,
          effectiveFrom: dateOnly(r.effectiveFrom),
          effectiveTo: r.effectiveTo ? dateOnly(r.effectiveTo) : null,
        })),
        { regionId: opts.regionId, contractorId: c.id, at },
      );
      // tiers 1–2 are the contractor's own rate; 3–4 are the general rates everybody falls back to
      const own = hit && hit.row.contractorId === c.id ? hit.row.unitRate.toString() : null;
      return {
        id: c.id,
        name: c.name,
        trades: c.trades,
        servesRegion: !!opts.regionId && c.regions.some((r) => r.regionId === opts.regionId),
        hasRate: own !== null,
        rate: own,
      };
    })
    .sort((a, b) => Number(b.hasRate) - Number(a.hasRate) || Number(b.servesRegion) - Number(a.servesRegion));
}

/** One contractor's special rates: per item × region the current rate and every dated row behind it. */
export async function contractorRates(ctx: Ctx, contractorId: string) {
  viewer(ctx);
  const today = todayCairo();
  const rows = await db.laborRate.findMany({
    where: { contractorId },
    orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    select: {
      itemId: true,
      regionId: true,
      unitRate: true,
      effectiveFrom: true,
      effectiveTo: true,
      region: { select: { nameAr: true } },
      item: { select: { nameAr: true, isActive: true, unit: { select: { nameAr: true } } } },
    },
  });
  const series = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = `${r.itemId}|${r.regionId ?? ""}`;
    series.set(k, [...(series.get(k) ?? []), r]);
  }
  return [...series.values()]
    .map((list) => {
      const first = list[0]!;
      const current = list.find(
        (r) => dateOnly(r.effectiveFrom) <= today && (!r.effectiveTo || dateOnly(r.effectiveTo) >= today),
      );
      const next = [...list]
        .reverse()
        .map((r) => dateOnly(r.effectiveFrom))
        .filter((d) => d > today)
        // the list is newest first, so the first row of a date is the one that wins on it
        .map((d) => list.find((r) => dateOnly(r.effectiveFrom) === d)!)
        .find((r) => !current || !r.unitRate.eq(current.unitRate));
      return {
        next: next ? { rate: next.unitRate.toString(), effectiveFrom: dateOnly(next.effectiveFrom) } : null,
        itemId: first.itemId,
        itemName: first.item.nameAr,
        itemActive: first.item.isActive,
        unitName: first.item.unit.nameAr,
        regionId: first.regionId,
        regionName: first.region?.nameAr ?? null,
        rate: current?.unitRate.toString() ?? null,
        history: list.map((r) => ({ rate: r.unitRate.toString(), effectiveFrom: dateOnly(r.effectiveFrom) })),
      };
    })
    .sort((a, b) => a.itemName.localeCompare(b.itemName, "ar"));
}

// ───────────── labour matrix ─────────────

async function laborWhere(opts: { q?: string; categoryId?: string }): Promise<Prisma.CatalogItemWhereInput> {
  const categoryIds = opts.categoryId ? await subtreeIds(db, opts.categoryId) : undefined;
  return itemWhere({ q: opts.q, mode: "BOM_PLUS_LABOR" }, categoryIds);
}

export async function laborItemIds(ctx: Ctx, opts: { q?: string; categoryId?: string }) {
  viewer(ctx);
  const rows = await db.catalogItem.findMany({ where: await laborWhere(opts), select: { id: true } });
  return rows.map((r) => r.id);
}

export async function laborMatrix(
  ctx: Ctx,
  opts: { q?: string; categoryId?: string; page?: number; pageSize?: number },
) {
  viewer(ctx);
  const today = todayCairo();
  const page = opts.page ?? 1;
  const pageSize = opts.pageSize ?? GRID_PAGE_SIZE;
  const where = await laborWhere(opts);
  const [total, items] = await Promise.all([
    db.catalogItem.count({ where }),
    db.catalogItem.findMany({
      where,
      orderBy: [{ nameAr: "asc" }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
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
    }),
  ]);
  const rows = items.map((i) => {
    const defaults: Record<string, string> = {};
    const overrides = new Set<string>();
    // rows are oldest first: the last one of a later date is the one that wins on it
    const later = new Map<string, Map<string, string>>();
    for (const r of i.laborRates) {
      const from = dateOnly(r.effectiveFrom);
      if (from > today && !r.contractorId) {
        const k = r.regionId ?? "";
        later.set(k, (later.get(k) ?? new Map()).set(from, r.unitRate.toString()));
      }
      if (from > today || (r.effectiveTo && dateOnly(r.effectiveTo) < today)) continue;
      if (r.contractorId) overrides.add(`${r.contractorId}|${r.regionId ?? ""}`);
      else defaults[r.regionId ?? ""] = r.unitRate.toString();
    }
    const scheduled: Record<string, { rate: string; effectiveFrom: string } | undefined> = {};
    for (const [regionId, dates] of later) {
      const hit = [...dates].find(([, rate]) => !defaults[regionId] || !D(rate).eq(defaults[regionId]!));
      if (hit) scheduled[regionId] = { effectiveFrom: hit[0], rate: hit[1] };
    }
    return {
      id: i.id,
      code: i.code,
      nameAr: i.nameAr,
      unitName: i.unit.nameAr,
      defaults,
      scheduled,
      overrides: overrides.size,
    };
  });
  return { rows, total, page, pageSize };
}
