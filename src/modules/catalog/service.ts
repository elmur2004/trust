/**
 * Catalog writes (docs/modules/02-catalog-pricing.md). Every write: assertCan("catalog.edit") → one transaction →
 * AuditLog. Entities are archived (isActive=false), never deleted. Price history is insert-only (DB trigger).
 */
import "server-only";
import { searchKeyOf } from "@/lib/arabic";
import { audit, type AuditAction } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, NotFound, Validation } from "@/lib/errors";
import { applyPctChange, D, perBaseUnit } from "@/lib/money";
import { asDbDate, dateOnly } from "@/lib/time";
import { itemWhere, subtreeIds } from "./filters";
import { lockItems } from "./lock";
import type {
  BulkFixedInput,
  BulkLaborInput,
  BulkLaborPreviewInput,
  BulkPriceInput,
  BulkPricePreviewInput,
  CategoryInput,
  ContractorInput,
  FixedPreviewInput,
  ItemInput,
  LaborRateInput,
  MaterialInput,
  PriceInput,
  RegionInput,
  SetActiveInput,
  SetBundlesInput,
  SetComponentsInput,
  SupplierInput,
  UnitInput,
} from "./schema";

const editor = (ctx: Ctx) => assertCan(ctx, "catalog.edit");

const log = (
  tx: Tx,
  ctx: Ctx,
  action: AuditAction,
  entityType: string,
  entityId: string,
  before: unknown,
  after: unknown,
) => audit(tx, { actorId: ctx.userId, action, entityType, entityId, before, after });

// ───────────── units & regions ─────────────

export async function saveUnit(ctx: Ctx, input: UnitInput) {
  editor(ctx);
  return db.$transaction(async (tx) => {
    if (!input.id) {
      const u = await tx.unit.create({ data: { code: input.code, nameAr: input.nameAr, nameEn: input.nameEn } });
      await log(tx, ctx, "catalog.unit.save", "Unit", u.id, null, u);
      return { id: u.id };
    }
    const before = await tx.unit.findUnique({ where: { id: input.id } });
    if (!before) throw NotFound("الوحدة");
    if (before.code !== input.code) {
      const used =
        (await tx.material.count({ where: { OR: [{ baseUnitId: before.id }, { purchaseUnitId: before.id }] } })) +
        (await tx.catalogItem.count({ where: { unitId: before.id } }));
      if (used > 0) throw Conflict("UNIT_IN_USE", "كود الوحدة مستخدم في خامات أو بنود ومينفعش يتغيّر");
    }
    const after = await tx.unit.update({
      where: { id: input.id },
      data: { code: input.code, nameAr: input.nameAr, nameEn: input.nameEn },
    });
    await log(tx, ctx, "catalog.unit.save", "Unit", after.id, before, after);
    return { id: after.id };
  });
}

export async function saveRegion(ctx: Ctx, input: RegionInput) {
  editor(ctx);
  return db.$transaction(async (tx) => {
    const before = input.id ? await tx.region.findUnique({ where: { id: input.id } }) : null;
    if (input.id && !before) throw NotFound("المنطقة");
    const after = input.id
      ? await tx.region.update({
          where: { id: input.id },
          data: { nameAr: input.nameAr, nameEn: input.nameEn ?? null },
        })
      : await tx.region.create({ data: { nameAr: input.nameAr, nameEn: input.nameEn ?? null } });
    await log(tx, ctx, "catalog.region.save", "Region", after.id, before, after);
    return { id: after.id };
  });
}

/** New references must point at active rows (archived ones stay visible on old data only). 422 otherwise. */
async function assertActiveRefs(
  tx: Tx,
  refs: {
    materialIds?: string[];
    supplierId?: string | null;
    contractorId?: string | null;
    regionId?: string | null;
    categoryId?: string | null;
    unitId?: string | null;
  },
) {
  const bad = (n: number, expected: number) => n !== expected;
  if (refs.materialIds?.length) {
    const ids = [...new Set(refs.materialIds)];
    if (bad(await tx.material.count({ where: { id: { in: ids }, isActive: true } }), ids.length))
      throw Validation("خامة مؤرشفة أو مش موجودة", [{ message: "INACTIVE_REFERENCE" }]);
  }
  if (refs.supplierId && bad(await tx.supplier.count({ where: { id: refs.supplierId, isActive: true } }), 1))
    throw Validation("المورد مؤرشف أو مش موجود", [{ message: "INACTIVE_REFERENCE" }]);
  if (refs.contractorId && bad(await tx.contractor.count({ where: { id: refs.contractorId, isActive: true } }), 1))
    throw Validation("المقاول مؤرشف أو مش موجود", [{ message: "INACTIVE_REFERENCE" }]);
  if (refs.regionId && bad(await tx.region.count({ where: { id: refs.regionId, isActive: true } }), 1))
    throw Validation("المنطقة مؤرشفة أو مش موجودة", [{ message: "INACTIVE_REFERENCE" }]);
  if (refs.categoryId && bad(await tx.itemCategory.count({ where: { id: refs.categoryId, isActive: true } }), 1))
    throw Validation("القسم مؤرشف أو مش موجود", [{ message: "INACTIVE_REFERENCE" }]);
  if (refs.unitId && bad(await tx.unit.count({ where: { id: refs.unitId, isActive: true } }), 1))
    throw Validation("الوحدة مؤرشفة أو مش موجودة", [{ message: "INACTIVE_REFERENCE" }]);
}

// ───────────── archive (any catalog entity) ─────────────

const ARCHIVABLE = ["unit", "region", "supplier", "contractor", "category", "material", "item"] as const;
export type Archivable = (typeof ARCHIVABLE)[number];
const MODEL: Record<Archivable, string> = {
  unit: "Unit",
  region: "Region",
  supplier: "Supplier",
  contractor: "Contractor",
  category: "ItemCategory",
  material: "Material",
  item: "CatalogItem",
};

export async function setActive(ctx: Ctx, kind: Archivable, input: SetActiveInput) {
  editor(ctx);
  return db.$transaction(async (tx) => {
    const data = { isActive: input.active };
    const where = { id: input.id };
    const ops = {
      unit: () => tx.unit.update({ where, data }),
      region: () => tx.region.update({ where, data }),
      supplier: () => tx.supplier.update({ where, data }),
      contractor: () => tx.contractor.update({ where, data }),
      category: () => tx.itemCategory.update({ where, data }),
      material: () => tx.material.update({ where, data }),
      item: () => tx.catalogItem.update({ where, data }),
    } satisfies Record<Archivable, () => Promise<unknown>>;
    await ops[kind]();
    await log(tx, ctx, "catalog.archive", MODEL[kind], input.id, { active: !input.active }, { active: input.active });
    return { id: input.id };
  });
}

// ───────────── suppliers & contractors ─────────────

export async function saveSupplier(ctx: Ctx, input: SupplierInput) {
  editor(ctx);
  return db.$transaction(async (tx) => {
    const data = {
      name: input.name,
      phone: input.phone ?? null,
      category: input.category ?? null,
      notes: input.notes ?? null,
      searchKey: searchKeyOf(input.name, input.category, input.phone),
    };
    const before = input.id ? await tx.supplier.findUnique({ where: { id: input.id } }) : null;
    if (input.id && !before) throw NotFound("المورد");
    const after = input.id
      ? await tx.supplier.update({ where: { id: input.id }, data })
      : await tx.supplier.create({ data });
    await log(tx, ctx, "catalog.supplier.save", "Supplier", after.id, before, after);
    return { id: after.id };
  });
}

export async function saveContractor(ctx: Ctx, input: ContractorInput) {
  editor(ctx);
  return db.$transaction(async (tx) => {
    const data = {
      name: input.name,
      phone: input.phone ?? null,
      trades: input.trades,
      rating: input.rating ?? null,
      notes: input.notes ?? null,
      searchKey: searchKeyOf(input.name, ...input.trades, input.phone),
    };
    const before = input.id
      ? await tx.contractor.findUnique({ where: { id: input.id }, include: { regions: true } })
      : null;
    if (input.id && !before) throw NotFound("المقاول");
    const after = input.id
      ? await tx.contractor.update({ where: { id: input.id }, data })
      : await tx.contractor.create({ data });
    await tx.contractorRegion.deleteMany({ where: { contractorId: after.id } });
    if (input.regionIds.length)
      await tx.contractorRegion.createMany({
        data: [...new Set(input.regionIds)].map((regionId) => ({ contractorId: after.id, regionId })),
      });
    await log(tx, ctx, "catalog.contractor.save", "Contractor", after.id, before, {
      ...after,
      regionIds: input.regionIds,
    });
    return { id: after.id };
  });
}

// ───────────── categories (max depth 2: section → subsection) ─────────────

export async function saveCategory(ctx: Ctx, input: CategoryInput) {
  editor(ctx);
  return db.$transaction(async (tx) => {
    const parentId = input.parentId ?? null;
    if (parentId) {
      if (parentId === input.id) throw Validation("القسم مينفعش يكون تحت نفسه", [{ message: "CATEGORY_DEPTH" }]);
      const parent = await tx.itemCategory.findUnique({ where: { id: parentId }, select: { parentId: true } });
      if (!parent) throw NotFound("القسم الرئيسي");
      if (parent.parentId) throw Validation("الأقسام مستويين بس", [{ message: "CATEGORY_DEPTH" }]);
      if (input.id && (await tx.itemCategory.count({ where: { parentId: input.id } })) > 0)
        throw Validation("القسم ده تحته أقسام، مينفعش ينقل تحت قسم تاني", [{ message: "CATEGORY_DEPTH" }]);
    }
    const data = { nameAr: input.nameAr, nameEn: input.nameEn ?? null, parentId, sortOrder: input.sortOrder };
    const before = input.id ? await tx.itemCategory.findUnique({ where: { id: input.id } }) : null;
    if (input.id && !before) throw NotFound("القسم");
    const after = input.id
      ? await tx.itemCategory.update({ where: { id: input.id }, data })
      : await tx.itemCategory.create({ data });
    await log(tx, ctx, "catalog.category.save", "ItemCategory", after.id, before, after);
    return { id: after.id };
  });
}

// ───────────── materials & prices ─────────────

export async function saveMaterial(ctx: Ctx, input: MaterialInput) {
  editor(ctx);
  return db.$transaction(async (tx) => {
    const before = input.id
      ? await tx.material.findUnique({ where: { id: input.id }, include: { conversions: true } })
      : null;
    if (input.id && !before) throw NotFound("الخامة");
    if (before && before.baseUnitId !== input.baseUnitId) {
      const used =
        (await tx.materialPrice.count({ where: { materialId: before.id } })) +
        (await tx.itemComponent.count({ where: { materialId: before.id } })) +
        (await tx.stockMovement.count({ where: { materialId: before.id } }));
      if (used > 0) throw Conflict("BASE_UNIT_LOCKED", "وحدة الخامة الأساسية مستخدمة في أسعار أو بنود ومينفعش تتغيّر");
    }
    if (input.conversions.some((c) => c.fromUnitId === input.baseUnitId))
      throw Validation("التحويل لازم يكون من وحدة غير الوحدة الأساسية", [{ message: "CONVERSION_SAME_UNIT" }]);
    const data = {
      code: input.code ?? null,
      nameAr: input.nameAr,
      nameEn: input.nameEn ?? null,
      baseUnitId: input.baseUnitId,
      purchaseUnitId: input.purchaseUnitId ?? null,
      defaultWastePct: D(input.defaultWastePct),
      searchKey: searchKeyOf(input.code, input.nameAr, input.nameEn),
    };
    const after = input.id
      ? await tx.material.update({ where: { id: input.id }, data })
      : await tx.material.create({ data });
    await tx.materialUnitConversion.deleteMany({ where: { materialId: after.id } });
    if (input.conversions.length)
      await tx.materialUnitConversion.createMany({
        data: input.conversions.map((c) => ({
          materialId: after.id,
          fromUnitId: c.fromUnitId,
          toUnitId: input.baseUnitId,
          factor: D(c.factor),
        })),
      });
    await log(tx, ctx, "catalog.material.save", "Material", after.id, before, {
      ...after,
      conversions: input.conversions,
    });
    return { id: after.id };
  });
}

/** Price per base unit for a price entered per `priceUnitId` (via the material's conversions). */
async function toBasePrice(tx: Tx, materialId: string, unitPrice: string, priceUnitId: string | null | undefined) {
  const m = await tx.material.findUnique({ where: { id: materialId }, select: { baseUnitId: true } });
  if (!m) throw NotFound("الخامة");
  if (!priceUnitId || priceUnitId === m.baseUnitId) return D(unitPrice);
  const conv = await tx.materialUnitConversion.findFirst({
    where: { materialId, fromUnitId: priceUnitId, toUnitId: m.baseUnitId },
    select: { factor: true },
  });
  if (!conv) throw Validation("مفيش تحويل من الوحدة دي للوحدة الأساسية للخامة", [{ message: "NO_CONVERSION" }]);
  return perBaseUnit(unitPrice, conv.factor);
}

export async function addMaterialPrice(ctx: Ctx, input: PriceInput) {
  editor(ctx);
  return db.$transaction(async (tx) => {
    await assertActiveRefs(tx, {
      materialIds: [input.materialId],
      supplierId: input.supplierId,
      regionId: input.regionId,
    });
    const unitPrice = await toBasePrice(tx, input.materialId, input.unitPrice, input.priceUnitId);
    const row = await tx.materialPrice.create({
      data: {
        materialId: input.materialId,
        regionId: input.regionId ?? null,
        supplierId: input.supplierId ?? null,
        unitPrice,
        effectiveFrom: asDbDate(input.effectiveFrom),
        source: "manual",
        createdById: ctx.userId,
      },
    });
    await log(tx, ctx, "catalog.price.add", "MaterialPrice", row.id, null, {
      ...row,
      entered: { unitPrice: input.unitPrice, priceUnitId: input.priceUnitId ?? null },
    });
    const later = laterValues(await laterPrices(tx, row), row.unitPrice);
    return { id: row.id, unitPrice: row.unitPrice.toString(), later };
  });
}

// ───────────── prices scheduled for later ─────────────
// A new price never changes a later row of its series: the answer names them, and the user may ask for the new value
// on those dates too (more rows; on one day the newest row wins, as in pricing.ts).

export interface LaterPrice {
  effectiveFrom: string;
  value: string;
}

/** The winning row of every later date, oldest date first. `rows` come ordered date asc, createdAt desc, id desc. */
const winnerPerDate = <T extends { effectiveFrom: Date }>(rows: T[]) =>
  [...new Map([...rows].reverse().map((r) => [r.effectiveFrom.getTime(), r])).values()].reverse();

const laterOrder = [{ effectiveFrom: "asc" }, { createdAt: "desc" }, { id: "desc" }] as const;

interface PriceSeries {
  materialId: string;
  regionId: string | null;
  supplierId: string | null;
  effectiveFrom: Date;
}
const laterPrices = async (tx: Tx, s: PriceSeries) =>
  winnerPerDate(
    await tx.materialPrice.findMany({
      where: {
        materialId: s.materialId,
        regionId: s.regionId,
        supplierId: s.supplierId,
        effectiveFrom: { gt: s.effectiveFrom },
      },
      orderBy: [...laterOrder],
    }),
  ).map((r) => ({ ...r, value: r.unitPrice }));

interface RateSeries {
  itemId: string;
  regionId: string | null;
  contractorId: string | null;
  effectiveFrom: Date;
}
const laterRates = async (tx: Tx, s: RateSeries) =>
  winnerPerDate(
    await tx.laborRate.findMany({
      where: {
        itemId: s.itemId,
        regionId: s.regionId,
        contractorId: s.contractorId,
        effectiveFrom: { gt: s.effectiveFrom },
      },
      orderBy: [...laterOrder],
    }),
  ).map((r) => ({ ...r, value: r.unitRate }));

/** The later dates whose value differs from the one just written. */
const laterValues = (rows: { effectiveFrom: Date; value: { toString(): string } }[], now: { toString(): string }) =>
  rows
    .filter((r) => r.value.toString() !== now.toString())
    .map((r): LaterPrice => ({ effectiveFrom: dateOnly(r.effectiveFrom), value: r.value.toString() }));

/** Writes a price already added on every later date of its series that still differs. Safe to repeat. */
export async function applyPriceToLater(ctx: Ctx, input: { id: string }) {
  editor(ctx);
  return db.$transaction(async (tx) => {
    await lockBulk(tx);
    const row = await tx.materialPrice.findUnique({ where: { id: input.id } });
    if (!row) throw NotFound("السعر");
    const later = (await laterPrices(tx, row)).filter((l) => !l.unitPrice.eq(row.unitPrice));
    for (const l of later) {
      const added = await tx.materialPrice.create({
        data: {
          materialId: row.materialId,
          regionId: row.regionId,
          supplierId: row.supplierId,
          unitPrice: row.unitPrice,
          effectiveFrom: l.effectiveFrom,
          effectiveTo: l.effectiveTo,
          source: "manual",
          createdById: ctx.userId,
        },
      });
      await log(tx, ctx, "catalog.price.add", "MaterialPrice", added.id, { replaces: l.id }, added);
    }
    return { created: later.length };
  });
}

/** The same for a labour rate. */
export async function applyRateToLater(ctx: Ctx, input: { id: string }) {
  editor(ctx);
  return db.$transaction(async (tx) => {
    await lockBulk(tx);
    const row = await tx.laborRate.findUnique({ where: { id: input.id } });
    if (!row) throw NotFound("المصنعية");
    const later = (await laterRates(tx, row)).filter((l) => !l.unitRate.eq(row.unitRate));
    for (const l of later) {
      const added = await tx.laborRate.create({
        data: {
          itemId: row.itemId,
          regionId: row.regionId,
          contractorId: row.contractorId,
          unitRate: row.unitRate,
          effectiveFrom: l.effectiveFrom,
          effectiveTo: l.effectiveTo,
          createdById: ctx.userId,
        },
      });
      await log(tx, ctx, "catalog.labor.add", "LaborRate", added.id, { replaces: l.id }, added);
    }
    return { created: later.length };
  });
}

interface SeriesRow {
  id: string;
  key: string;
  value: string;
  effectiveFrom: Date;
  createdAt: Date;
}

/** Latest row (≤ date) of every series, newest effectiveFrom → createdAt → id. */
function latestPerSeries<T extends SeriesRow>(rows: T[]): T[] {
  const best = new Map<string, T>();
  for (const r of rows) {
    const b = best.get(r.key);
    if (
      !b ||
      r.effectiveFrom > b.effectiveFrom ||
      (r.effectiveFrom.getTime() === b.effectiveFrom.getTime() &&
        (r.createdAt > b.createdAt || (r.createdAt.getTime() === b.createdAt.getTime() && r.id > b.id)))
    )
      best.set(r.key, r);
  }
  return [...best.values()];
}

const lockBulk = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('catalog.bulk'))`;

/**
 * Bulk updates are serialised (advisory lock) and idempotent by the client's mutation id: a double click or a retry
 * returns the first result instead of compounding the percentage on the row it just created.
 */
async function beginBulk(
  tx: Tx,
  action: "catalog.price.bulk" | "catalog.labor.bulk" | "catalog.item.fixedBulk",
  batchId: string,
) {
  await lockBulk(tx);
  const prev = await tx.auditLog.findFirst({ where: { action, entityId: batchId }, select: { after: true } });
  return prev ? { created: Number((prev.after as { created?: number } | null)?.created ?? 0), batchId } : null;
}

/** The current series a bulk price change touches, and for those with later prices the winner of each later date. */
async function bulkPriceSeries(tx: Tx, input: BulkPricePreviewInput) {
  const at = asDbDate(input.effectiveFrom);
  const where = {
    materialId: { in: input.materialIds },
    ...(input.regionId ? { regionId: input.regionId } : {}),
    ...(input.supplierId ? { supplierId: input.supplierId } : {}),
  };
  const keyOf = (r: { materialId: string; regionId: string | null; supplierId: string | null }) =>
    `${r.materialId}|${r.regionId ?? ""}|${r.supplierId ?? ""}`;
  const rows = await tx.materialPrice.findMany({
    where: { ...where, effectiveFrom: { lte: at }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: at } }] },
  });
  const latest = latestPerSeries(rows.map((r) => ({ ...r, key: keyOf(r), value: r.unitPrice.toString() })));
  const keys = new Set(latest.map((r) => r.key));
  const later = await tx.materialPrice.findMany({
    where: { ...where, effectiveFrom: { gt: at } },
    orderBy: [...laterOrder],
  });
  const bySeries = new Map<string, typeof later>();
  for (const r of later) if (keys.has(keyOf(r))) bySeries.set(keyOf(r), [...(bySeries.get(keyOf(r)) ?? []), r]);
  return { at, latest, scheduled: bySeries.size, later: [...bySeries.values()].flatMap(winnerPerDate) };
}

export async function previewBulkPrices(ctx: Ctx, input: BulkPricePreviewInput) {
  editor(ctx);
  const s = await bulkPriceSeries(db, input);
  return { series: s.latest.length, scheduled: s.scheduled };
}

/** "+7% from <date>" on every current (region, supplier) series of the selected materials. One audit row. */
export async function bulkAdjustPrices(ctx: Ctx, input: BulkPriceInput) {
  editor(ctx);
  const batchId = input.clientMutationId;
  return db.$transaction(async (tx) => {
    const done = await beginBulk(tx, "catalog.price.bulk", batchId);
    if (done) return done;
    const { at, latest, scheduled, later } = await bulkPriceSeries(tx, input);
    if (latest.length === 0) throw Validation("مفيش أسعار حالية للخامات دي", [{ message: "NO_CURRENT_PRICES" }]);
    const rows = [...latest.map((r) => ({ ...r, effectiveFrom: at })), ...(input.includeLater ? later : [])];
    await tx.materialPrice.createMany({
      data: rows.map((r) => ({
        materialId: r.materialId,
        regionId: r.regionId,
        supplierId: r.supplierId,
        unitPrice: applyPctChange(r.unitPrice, input.pct),
        effectiveFrom: r.effectiveFrom,
        effectiveTo: r.effectiveTo,
        source: `bulk:${batchId}`,
        createdById: ctx.userId,
      })),
    });
    await log(tx, ctx, "catalog.price.bulk", "MaterialPrice", batchId, null, {
      pct: input.pct,
      effectiveFrom: input.effectiveFrom,
      materials: input.materialIds.length,
      created: rows.length,
      scheduled,
      includeLater: !!input.includeLater,
      regionId: input.regionId ?? null,
      supplierId: input.supplierId ?? null,
    });
    return { created: rows.length, batchId };
  });
}

// ───────────── items & BOM ─────────────

export async function saveItem(ctx: Ctx, input: ItemInput) {
  editor(ctx);
  return db.$transaction(async (tx) => {
    if (input.id) await lockItems(tx, [input.id]);
    const before = input.id ? await tx.catalogItem.findUnique({ where: { id: input.id } }) : null;
    if (input.id && !before) throw NotFound("البند");
    // the form posts the fixed price it was opened with: it must not undo a change made meanwhile
    if (before && input.revision !== before.revision)
      throw Conflict("STALE", "سعر البند اتغيّر وانت فاتحه؛ حمّل البند تاني وشوف السعر الجديد", [
        { message: "ITEM_STALE" },
      ]);
    // an archived category, unit or supplier the item already has stays; a new archived one is refused
    await assertActiveRefs(tx, {
      categoryId: input.categoryId === before?.categoryId ? null : input.categoryId,
      unitId: input.unitId === before?.unitId ? null : input.unitId,
      supplierId: input.supplierId === before?.supplierId ? null : input.supplierId,
    });
    const fixed = input.pricingMode === "FIXED" && input.fixedUnitPrice ? D(input.fixedUnitPrice) : null;
    const priceShapeChanged =
      !!before &&
      (before.pricingMode !== input.pricingMode ||
        before.unitId !== input.unitId ||
        before.supplierId !== (input.supplierId ?? null) ||
        (before.fixedUnitPrice?.toString() ?? null) !== (fixed?.toString() ?? null));
    const data = {
      code: input.code ?? null,
      nameAr: input.nameAr,
      nameEn: input.nameEn ?? null,
      descriptionAr: input.descriptionAr ?? null,
      descriptionEn: input.descriptionEn ?? null,
      clientLabelAr: input.clientLabelAr ?? null,
      categoryId: input.categoryId,
      unitId: input.unitId,
      supplierId: input.supplierId ?? null,
      pricingMode: input.pricingMode,
      fixedUnitPrice: fixed,
      searchKey: searchKeyOf(input.code, input.nameAr, input.nameEn),
      // only what the next line starts from: no price moved, so `revision` stays
      ...(input.takeoff
        ? {
            takeoffMeasure: input.takeoff.measure,
            takeoffRooms: input.takeoff.measure ? input.takeoff.rooms : [],
            takeoffFactor: D(input.takeoff.measure ? input.takeoff.factor : "1"),
          }
        : {}),
    };
    const after = input.id
      ? await tx.catalogItem.update({
          where: { id: input.id },
          data: { ...data, ...(priceShapeChanged ? { revision: { increment: 1 } } : {}) },
        })
      : await tx.catalogItem.create({ data });
    await log(tx, ctx, "catalog.item.save", "CatalogItem", after.id, before, after);
    return { id: after.id, revision: after.revision };
  });
}

/** Replaces the whole BOM in one transaction; bumps `revision` so drafts see "prices changed". */
export async function setItemComponents(ctx: Ctx, input: SetComponentsInput) {
  editor(ctx);
  return db.$transaction(async (tx) => {
    const item = await tx.catalogItem.findUnique({ where: { id: input.itemId }, include: { components: true } });
    if (!item) throw NotFound("البند");
    if (item.pricingMode === "FIXED" && input.components.length > 0)
      throw Validation("البند بسعر مقطوع مالوش مكونات", [{ message: "FIXED_NO_BOM" }]);
    // archived materials may stay in an existing BOM, but cannot be added to it
    const kept = new Set(item.components.map((c) => c.materialId));
    await assertActiveRefs(tx, { materialIds: input.components.map((c) => c.materialId).filter((m) => !kept.has(m)) });
    await tx.itemComponent.deleteMany({ where: { itemId: item.id } });
    if (input.components.length)
      await tx.itemComponent.createMany({
        data: input.components.map((c, i) => ({
          itemId: item.id,
          materialId: c.materialId,
          qtyPerUnit: D(c.qtyPerUnit),
          wastePct: c.wastePct ? D(c.wastePct) : null,
          isOptional: c.isOptional,
          sortOrder: i,
        })),
      });
    await tx.catalogItem.update({ where: { id: item.id }, data: { revision: { increment: 1 } } });
    await log(tx, ctx, "catalog.item.bom", "CatalogItem", item.id, item.components, input.components);
    return { id: item.id };
  });
}

// ───────────── related items ("بند بياخد معاه") ─────────────

/** Replaces the related items of one item. Archived items can't be added (ones already there may stay). */
export async function setItemBundles(ctx: Ctx, input: SetBundlesInput) {
  editor(ctx);
  return db.$transaction(async (tx) => {
    const item = await tx.catalogItem.findUnique({ where: { id: input.itemId }, include: { bundleFrom: true } });
    if (!item) throw NotFound("البند");
    const ids = input.bundles.map((b) => b.childItemId);
    if (ids.includes(item.id)) throw Validation("البند مينفعش ياخد نفسه", [{ message: "BUNDLE_SELF" }]);
    const before = item.bundleFrom.map((b) => ({ childItemId: b.childItemId, qtyRatio: b.qtyRatio.toString() }));
    const kept = new Set(before.map((b) => b.childItemId));
    const added = ids.filter((id) => !kept.has(id));
    if ((await tx.catalogItem.count({ where: { id: { in: added }, isActive: true } })) !== added.length)
      throw Validation("بند مؤرشف أو مش موجود", [{ message: "INACTIVE_REFERENCE" }]);
    await tx.itemBundle.deleteMany({ where: { parentItemId: item.id } });
    if (input.bundles.length)
      await tx.itemBundle.createMany({
        data: input.bundles.map((b) => ({
          parentItemId: item.id,
          childItemId: b.childItemId,
          qtyRatio: D(b.qtyRatio),
        })),
      });
    await log(tx, ctx, "catalog.item.bundles", "CatalogItem", item.id, before, input.bundles);
    return { id: item.id };
  });
}

// ───────────── bulk +% on fixed prices ─────────────

const fixedSelect = { id: true, code: true, nameAr: true, fixedUnitPrice: true } as const;

/** Old → new price of every active FIXED item the filter finds. Reads only. */
export async function previewFixedPrices(ctx: Ctx, input: FixedPreviewInput) {
  editor(ctx);
  const categoryIds = input.categoryId ? await subtreeIds(db, input.categoryId) : undefined;
  const rows = await db.catalogItem.findMany({
    where: {
      AND: [
        itemWhere({ q: input.q, supplierId: input.supplierId, mode: "FIXED" }, categoryIds),
        { fixedUnitPrice: { not: null } },
      ],
    },
    orderBy: { nameAr: "asc" },
    select: fixedSelect,
  });
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    nameAr: r.nameAr,
    from: r.fixedUnitPrice!.toString(),
    to: applyPctChange(r.fixedUnitPrice!, input.pct).toString(),
  }));
}

/** Applies the previewed raise now (fixed prices have no dated history): one audit row per item, one for the batch. */
export async function bulkAdjustFixedPrices(ctx: Ctx, input: BulkFixedInput) {
  editor(ctx);
  const batchId = input.clientMutationId;
  return db.$transaction(
    async (tx) => {
      const done = await beginBulk(tx, "catalog.item.fixedBulk", batchId);
      if (done) return done;
      const shown = new Map(input.items.map((i) => [i.id, D(i.from)]));
      // held until commit, so no price can move between the comparison and the write
      await lockItems(tx, [...shown.keys()]);
      const rows = await tx.catalogItem.findMany({
        where: { id: { in: [...shown.keys()] }, isActive: true, pricingMode: "FIXED" },
        select: fixedSelect,
      });
      if (
        rows.length !== shown.size ||
        rows.some((r) => !r.fixedUnitPrice || !shown.get(r.id)!.eq(r.fixedUnitPrice.toString()))
      )
        throw Conflict("PRICES_CHANGED", "الأسعار اتغيّرت من ساعة المعاينة، اعملها تاني");
      for (const r of rows) {
        const next = applyPctChange(r.fixedUnitPrice!, input.pct);
        await tx.catalogItem.update({
          where: { id: r.id },
          data: { fixedUnitPrice: next, revision: { increment: 1 } },
        });
        await log(
          tx,
          ctx,
          "catalog.item.fixedPrice",
          "CatalogItem",
          r.id,
          { fixedUnitPrice: r.fixedUnitPrice!.toString() },
          { fixedUnitPrice: next.toString(), pct: input.pct, batchId },
        );
      }
      await log(tx, ctx, "catalog.item.fixedBulk", "CatalogItem", batchId, null, {
        pct: input.pct,
        created: rows.length,
      });
      return { created: rows.length, batchId };
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}

// ───────────── labour ─────────────

export async function addLaborRate(ctx: Ctx, input: LaborRateInput) {
  editor(ctx);
  return db.$transaction(async (tx) => {
    const item = await tx.catalogItem.findUnique({ where: { id: input.itemId }, select: { pricingMode: true } });
    if (!item) throw NotFound("البند");
    if (item.pricingMode === "FIXED")
      throw Validation("البند المقطوع مالوش مصنعية", [{ message: "IMPORT_FIXED_NO_LABOR" }]);
    await assertActiveRefs(tx, { contractorId: input.contractorId, regionId: input.regionId });
    const row = await tx.laborRate.create({
      data: {
        itemId: input.itemId,
        regionId: input.regionId ?? null,
        contractorId: input.contractorId ?? null,
        unitRate: D(input.unitRate),
        effectiveFrom: asDbDate(input.effectiveFrom),
        createdById: ctx.userId,
      },
    });
    await log(tx, ctx, "catalog.labor.add", "LaborRate", row.id, null, row);
    const later = laterValues(await laterRates(tx, row), row.unitRate);
    return { id: row.id, unitRate: row.unitRate.toString(), later };
  });
}

/** The current default (non-contractor) series of the selected items, and their later winners. */
async function bulkLaborSeries(tx: Tx, input: BulkLaborPreviewInput) {
  const at = asDbDate(input.effectiveFrom);
  const where = {
    itemId: { in: input.itemIds },
    contractorId: null,
    ...(input.regionId ? { regionId: input.regionId } : {}),
  };
  const keyOf = (r: { itemId: string; regionId: string | null }) => `${r.itemId}|${r.regionId ?? ""}`;
  const rows = await tx.laborRate.findMany({
    where: { ...where, effectiveFrom: { lte: at }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: at } }] },
  });
  const latest = latestPerSeries(rows.map((r) => ({ ...r, key: keyOf(r), value: r.unitRate.toString() })));
  const keys = new Set(latest.map((r) => r.key));
  const later = await tx.laborRate.findMany({
    where: { ...where, effectiveFrom: { gt: at } },
    orderBy: [...laterOrder],
  });
  const bySeries = new Map<string, typeof later>();
  for (const r of later) if (keys.has(keyOf(r))) bySeries.set(keyOf(r), [...(bySeries.get(keyOf(r)) ?? []), r]);
  return { at, latest, scheduled: bySeries.size, later: [...bySeries.values()].flatMap(winnerPerDate) };
}

export async function previewBulkLabor(ctx: Ctx, input: BulkLaborPreviewInput) {
  editor(ctx);
  const s = await bulkLaborSeries(db, input);
  return { series: s.latest.length, scheduled: s.scheduled };
}

/** "+5% from <date>" on every current default (non-contractor) labour series of the selected items. */
export async function bulkAdjustLaborRates(ctx: Ctx, input: BulkLaborInput) {
  editor(ctx);
  const batchId = input.clientMutationId;
  return db.$transaction(async (tx) => {
    const done = await beginBulk(tx, "catalog.labor.bulk", batchId);
    if (done) return done;
    const { at, latest, scheduled, later } = await bulkLaborSeries(tx, input);
    if (latest.length === 0) throw Validation("مفيش مصنعيات حالية للبنود دي", [{ message: "NO_CURRENT_PRICES" }]);
    const rows = [...latest.map((r) => ({ ...r, effectiveFrom: at })), ...(input.includeLater ? later : [])];
    await tx.laborRate.createMany({
      data: rows.map((r) => ({
        itemId: r.itemId,
        regionId: r.regionId,
        contractorId: null,
        unitRate: applyPctChange(r.unitRate, input.pct),
        effectiveFrom: r.effectiveFrom,
        effectiveTo: r.effectiveTo,
        createdById: ctx.userId,
      })),
    });
    await log(tx, ctx, "catalog.labor.bulk", "LaborRate", batchId, null, {
      pct: input.pct,
      effectiveFrom: dateOnly(at),
      items: input.itemIds.length,
      created: rows.length,
      scheduled,
      includeLater: !!input.includeLater,
      regionId: input.regionId ?? null,
    });
    return { created: rows.length, batchId };
  });
}
