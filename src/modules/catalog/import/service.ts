/**
 * XLSX import, plan + commit. Dry run = the plan only. Commit re-plans INSIDE one transaction under an advisory
 * lock (two commits of the same file never both create rows), all or nothing; refused while any row has an error
 * unless `validOnly` (error rows are skipped; a BOM item with any error row is skipped whole). Matching: code, then
 * the normalised Arabic name. Units and regions must exist; missing suppliers and categories are created.
 * Existing rows: only non-empty mapped cells change a field (unmapped or empty cells never wipe data).
 * A price/labour row is inserted only when it differs from the series value at its own effective date.
 */
import "server-only";
import { normalizeArabic, searchKeyOf } from "@/lib/arabic";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Validation } from "@/lib/errors";
import { D, type Decimal } from "@/lib/money";
import { asDbDate, dateOnly, todayCairo } from "@/lib/time";
import type { ImportKind, ParsedRow, RowError } from "./parse";

export interface ImportSummary {
  rows: number;
  validRows: number;
  create: number;
  update: number;
  prices: number;
  createSuppliers: string[];
  createCategories: string[];
  errors: RowError[];
  committed: boolean;
}

const key = (s: string | null | undefined) => (s ? normalizeArabic(s) : "");
const findBy = (map: Map<string, string>, code: string | null | undefined, name: string | null | undefined) =>
  (code && map.get(key(code))) || (name && map.get(key(name))) || null;

interface Lookups {
  units: Map<string, string>;
  regions: Map<string, string>;
  suppliers: Map<string, string>;
  categories: Map<string, string>;
  materials: Map<string, string>;
  items: Map<string, string>;
}

/** Runs query thunks one after another (no concurrent queries on a transaction connection). */
async function sequential<T extends readonly (() => Promise<unknown>)[]>(
  fns: T,
): Promise<{ [K in keyof T]: Awaited<ReturnType<T[K]>> }> {
  const out: unknown[] = [];
  for (const f of fns) out.push(await f());
  return out as never;
}

async function loadLookups(tx: Tx | typeof db): Promise<Lookups> {
  // sequential: inside a transaction all queries share one connection
  const [units, regions, suppliers, categories, materials, items] = await sequential([
    () => tx.unit.findMany({ where: { isActive: true }, select: { id: true, code: true, nameAr: true, nameEn: true } }),
    () => tx.region.findMany({ where: { isActive: true }, select: { id: true, nameAr: true, nameEn: true } }),
    () => tx.supplier.findMany({ select: { id: true, name: true } }),
    () => tx.itemCategory.findMany({ select: { id: true, nameAr: true } }),
    () => tx.material.findMany({ select: { id: true, code: true, nameAr: true } }),
    () => tx.catalogItem.findMany({ select: { id: true, code: true, nameAr: true } }),
  ] as const);
  const L: Lookups = {
    units: new Map(),
    regions: new Map(),
    suppliers: new Map(),
    categories: new Map(),
    materials: new Map(),
    items: new Map(),
  };
  const put = (map: Map<string, string>, k: string | null, id: string) => {
    if (k) map.set(key(k), id);
  };
  for (const u of units) [u.code, u.nameAr, u.nameEn].forEach((k) => put(L.units, k, u.id));
  for (const r of regions) [r.nameAr, r.nameEn].forEach((k) => put(L.regions, k, r.id));
  for (const s of suppliers) put(L.suppliers, s.name, s.id);
  for (const c of categories) put(L.categories, c.nameAr, c.id);
  for (const x of materials) [x.code, x.nameAr].forEach((k) => put(L.materials, k, x.id));
  for (const x of items) [x.code, x.nameAr].forEach((k) => put(L.items, k, x.id));
  return L;
}

type Planned = ParsedRow & { _id: string | null; _unit?: string; _region?: string | null };

/** Plan per row; resolves references or records an error. */
function plan(kind: ImportKind, rows: ParsedRow[], L: Lookups, errors: RowError[]) {
  const out: Planned[] = [];
  const newSuppliers = new Set<string>();
  const newCategories = new Set<string>();
  const seen = new Set<string>();
  const badBomItems = new Set<string>();
  for (const r of rows) {
    const err = (column: string, code: string) => errors.push({ row: r.row, column, code });
    const before = errors.length;
    if (kind === "bom") {
      const item = findBy(L.items, r.v.item, r.v.item);
      const mat = findBy(L.materials, r.v.material, r.v.material);
      if (!item) err("item", "IMPORT_UNKNOWN_ITEM");
      if (!mat) err("material", "IMPORT_UNKNOWN_MATERIAL");
      if (item && mat) {
        const k = `${item}|${mat}`;
        if (seen.has(k)) err("material", "DUPLICATE_MATERIAL");
        seen.add(k);
      }
      if (errors.length === before) out.push({ ...r, v: { ...r.v, item, material: mat }, _id: item });
      else if (item) badBomItems.add(item);
      continue;
    }
    const unit = L.units.get(key(r.v.unit));
    if (!unit) err("unit", "IMPORT_UNKNOWN_UNIT");
    const region = r.v.region ? (L.regions.get(key(r.v.region)) ?? null) : null;
    if (r.v.region && !region) err("region", "IMPORT_UNKNOWN_REGION");
    const k = key(r.v.code) || key(r.v.nameAr);
    if (seen.has(k)) err("nameAr", "IMPORT_DUPLICATE_ROW");
    seen.add(k);
    if (kind === "items" && r.v.mode === "FIXED" && r.v.laborRate) err("laborRate", "IMPORT_FIXED_NO_LABOR");
    if (errors.length !== before) continue;
    if (r.v.supplier && !L.suppliers.has(key(r.v.supplier))) newSuppliers.add(r.v.supplier);
    if (kind === "items" && r.v.category && !L.categories.has(key(r.v.category))) newCategories.add(r.v.category);
    const id = kind === "materials" ? findBy(L.materials, r.v.code, r.v.nameAr) : findBy(L.items, r.v.code, r.v.nameAr);
    out.push({ ...r, _id: id, _unit: unit!, _region: region });
  }
  // a BOM is replaced whole: never commit a truncated one
  const planned = kind === "bom" ? out.filter((p) => !badBomItems.has(p._id!)) : out;
  return { planned, newSuppliers: [...newSuppliers], newCategories: [...newCategories] };
}

export async function runImport(
  ctx: Ctx,
  input: {
    kind: ImportKind;
    rows: ParsedRow[];
    parseErrors: RowError[];
    totalRows: number;
    commit: boolean;
    validOnly: boolean;
  },
): Promise<ImportSummary> {
  assertCan(ctx, "catalog.edit");
  const build = (L: Lookups) => {
    const errors = [...input.parseErrors];
    const p = plan(input.kind, input.rows, L, errors);
    const summary: ImportSummary = {
      rows: input.totalRows,
      validRows: p.planned.length,
      create: input.kind === "bom" ? 0 : p.planned.filter((x) => !x._id).length,
      update: input.kind === "bom" ? new Set(p.planned.map((x) => x._id)).size : p.planned.filter((x) => x._id).length,
      prices: p.planned.filter((x) => x.v.price || x.v.laborRate).length,
      createSuppliers: p.newSuppliers,
      createCategories: p.newCategories,
      errors: errors.sort((a, b) => a.row - b.row),
      committed: false,
    };
    return { ...p, summary };
  };

  if (!input.commit) return build(await loadLookups(db)).summary;

  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('catalog.import'))`;
      const L = await loadLookups(tx);
      const { planned, newSuppliers, newCategories, summary } = build(L);
      if (summary.errors.length && !input.validOnly)
        throw Validation("الملف فيه أخطاء", [{ message: "IMPORT_HAS_ERRORS" }]);
      if (planned.length === 0) throw Validation("مفيش صفوف صالحة", [{ message: "IMPORT_EMPTY" }]);
      const today = todayCairo();
      for (const name of newSuppliers) {
        const s = await tx.supplier.create({ data: { name, searchKey: searchKeyOf(name) } });
        L.suppliers.set(key(name), s.id);
      }
      for (const name of newCategories) {
        const c = await tx.itemCategory.create({ data: { nameAr: name } });
        L.categories.set(key(name), c.id);
      }
      const changes: Change[] = [];
      let inserted = 0;
      if (input.kind === "materials") inserted = await commitMaterials(tx, ctx, planned, L, today, changes);
      else if (input.kind === "items") inserted = await commitItems(tx, ctx, planned, L, today, changes);
      else await commitBom(tx, planned);

      const done = { ...summary, prices: inserted, committed: true };
      await audit(tx, {
        actorId: ctx.userId,
        action: "catalog.import",
        entityType: "CatalogImport",
        entityId: `${input.kind}:${today}`,
        after: { ...done, errors: done.errors.length, changes: changes.slice(0, 500) },
      });
      return done;
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}

type Change = { id: string; field: string; before: unknown; after: unknown };
type SeriesPoint = { effectiveFrom: Date; effectiveTo: Date | null; createdAt: Date; value: Decimal };

/** Value of a series at a date (newest effectiveFrom ≤ date, then createdAt; effectiveTo honoured). */
function seriesValueAt(rows: SeriesPoint[], at: string) {
  let best: SeriesPoint | undefined;
  for (const r of rows) {
    const from = dateOnly(r.effectiveFrom);
    if (from > at || (r.effectiveTo && dateOnly(r.effectiveTo) < at)) continue;
    if (
      !best ||
      r.effectiveFrom > best.effectiveFrom ||
      (r.effectiveFrom.getTime() === best.effectiveFrom.getTime() && r.createdAt > best.createdAt)
    )
      best = r;
  }
  return best?.value ?? null;
}

/** New rows get ids looked up the same way plan() matches: code first, then name. */
function idMap(created: { id: string; code: string | null; nameAr: string }[]) {
  const m = new Map<string, string>();
  for (const c of created) {
    m.set(key(c.nameAr), c.id);
    if (c.code) m.set(key(c.code), c.id);
  }
  return (p: Planned) => p._id ?? findBy(m, p.v.code, p.v.nameAr)!;
}

async function commitMaterials(tx: Tx, ctx: Ctx, planned: Planned[], L: Lookups, today: string, changes: Change[]) {
  const toCreate = planned.filter((p) => !p._id);
  const created = toCreate.length
    ? await tx.material.createManyAndReturn({
        data: toCreate.map((p) => ({
          code: p.v.code ? p.v.code.toUpperCase() : null,
          nameAr: p.v.nameAr!,
          nameEn: p.v.nameEn,
          baseUnitId: p._unit!,
          defaultWastePct: D(p.v.wastePct ?? "0"),
          searchKey: searchKeyOf(p.v.code, p.v.nameAr, p.v.nameEn),
        })),
        select: { id: true, code: true, nameAr: true },
      })
    : [];
  const idOf = idMap(created);
  for (const p of planned.filter((x) => x._id && x.v.wastePct !== null)) {
    const before = await tx.material.findUniqueOrThrow({ where: { id: p._id! }, select: { defaultWastePct: true } });
    if (before.defaultWastePct.eq(D(p.v.wastePct!))) continue;
    await tx.material.update({ where: { id: p._id! }, data: { defaultWastePct: D(p.v.wastePct!) } });
    changes.push({
      id: p._id!,
      field: "defaultWastePct",
      before: before.defaultWastePct.toString(),
      after: p.v.wastePct,
    });
  }

  const withPrice = planned.filter((p) => p.v.price);
  const ids = withPrice.map(idOf);
  const existing = await tx.materialPrice.findMany({
    where: { materialId: { in: ids } },
    select: {
      materialId: true,
      regionId: true,
      supplierId: true,
      unitPrice: true,
      effectiveFrom: true,
      effectiveTo: true,
      createdAt: true,
    },
  });
  const series = new Map<string, SeriesPoint[]>();
  for (const r of existing) {
    const k = `${r.materialId}|${r.regionId ?? ""}|${r.supplierId ?? ""}`;
    series.set(k, [...(series.get(k) ?? []), { ...r, value: r.unitPrice }]);
  }
  const data = withPrice
    .map((p, i) => ({
      materialId: ids[i]!,
      regionId: p._region ?? null,
      supplierId: p.v.supplier ? (L.suppliers.get(key(p.v.supplier)) ?? null) : null,
      unitPrice: D(p.v.price!),
      at: p.v.effectiveFrom ?? today,
    }))
    .filter((d) => {
      const cur = seriesValueAt(series.get(`${d.materialId}|${d.regionId ?? ""}|${d.supplierId ?? ""}`) ?? [], d.at);
      return !cur || !cur.eq(d.unitPrice);
    })
    .map(({ at, ...d }) => ({ ...d, effectiveFrom: asDbDate(at), source: `import:${today}`, createdById: ctx.userId }));
  if (data.length) await tx.materialPrice.createMany({ data });
  return data.length;
}

async function commitItems(tx: Tx, ctx: Ctx, planned: Planned[], L: Lookups, today: string, changes: Change[]) {
  const supplierOf = (p: Planned) => (p.v.supplier ? (L.suppliers.get(key(p.v.supplier)) ?? null) : null);
  const toCreate = planned.filter((p) => !p._id);
  const created = toCreate.length
    ? await tx.catalogItem.createManyAndReturn({
        data: toCreate.map((p) => ({
          code: p.v.code ? p.v.code.toUpperCase() : null,
          nameAr: p.v.nameAr!,
          nameEn: p.v.nameEn,
          categoryId: L.categories.get(key(p.v.category))!,
          unitId: p._unit!,
          supplierId: supplierOf(p),
          pricingMode: p.v.mode === "FIXED" ? ("FIXED" as const) : ("BOM_PLUS_LABOR" as const),
          fixedUnitPrice: p.v.mode === "FIXED" && p.v.fixedPrice ? D(p.v.fixedPrice) : null,
          searchKey: searchKeyOf(p.v.code, p.v.nameAr, p.v.nameEn),
        })),
        select: { id: true, code: true, nameAr: true },
      })
    : [];
  const idOf = idMap(created);

  for (const p of planned.filter((x) => x._id)) {
    const before = await tx.catalogItem.findUniqueOrThrow({
      where: { id: p._id! },
      select: {
        code: true,
        nameAr: true,
        nameEn: true,
        categoryId: true,
        unitId: true,
        supplierId: true,
        pricingMode: true,
        fixedUnitPrice: true,
      },
    });
    // only non-empty cells change a field; nothing is ever cleared by an import
    const next = {
      nameAr: p.v.nameAr ?? before.nameAr,
      nameEn: p.v.nameEn ?? before.nameEn,
      categoryId: p.v.category ? L.categories.get(key(p.v.category))! : before.categoryId,
      unitId: p._unit ?? before.unitId,
      supplierId: p.v.supplier ? supplierOf(p) : before.supplierId,
      pricingMode: p.v.mode ? (p.v.mode as "FIXED" | "BOM_PLUS_LABOR") : before.pricingMode,
      fixedUnitPrice: p.v.fixedPrice ? D(p.v.fixedPrice) : before.fixedUnitPrice,
    };
    if (next.pricingMode !== "FIXED") next.fixedUnitPrice = null;
    const diff = (Object.keys(next) as (keyof typeof next)[]).filter(
      (k) => String(next[k] ?? "") !== String(before[k] ?? ""),
    );
    if (diff.length === 0) continue;
    const shape = diff.some((k) => ["pricingMode", "unitId", "supplierId", "fixedUnitPrice"].includes(k));
    await tx.catalogItem.update({
      where: { id: p._id! },
      data: {
        ...next,
        searchKey: searchKeyOf(before.code, next.nameAr, next.nameEn),
        ...(shape ? { revision: { increment: 1 } } : {}),
      },
    });
    for (const k of diff)
      changes.push({ id: p._id!, field: k, before: before[k]?.toString() ?? null, after: next[k]?.toString() ?? null });
  }

  const withRate = planned.filter((p) => p.v.laborRate);
  const ids = withRate.map(idOf);
  const existing = await tx.laborRate.findMany({
    where: { itemId: { in: ids }, contractorId: null },
    select: { itemId: true, regionId: true, unitRate: true, effectiveFrom: true, effectiveTo: true, createdAt: true },
  });
  const series = new Map<string, SeriesPoint[]>();
  for (const r of existing) {
    const k = `${r.itemId}|${r.regionId ?? ""}`;
    series.set(k, [...(series.get(k) ?? []), { ...r, value: r.unitRate }]);
  }
  const data = withRate
    .map((p, i) => ({ itemId: ids[i]!, regionId: p._region ?? null, contractorId: null, unitRate: D(p.v.laborRate!) }))
    .filter((d) => {
      const cur = seriesValueAt(series.get(`${d.itemId}|${d.regionId ?? ""}`) ?? [], today);
      return !cur || !cur.eq(d.unitRate);
    })
    .map((d) => ({ ...d, effectiveFrom: asDbDate(today), createdById: ctx.userId }));
  if (data.length) await tx.laborRate.createMany({ data });
  return data.length;
}

async function commitBom(tx: Tx, planned: Planned[]) {
  const byItem = new Map<string, Planned[]>();
  for (const p of planned) byItem.set(p._id!, [...(byItem.get(p._id!) ?? []), p]);
  const fixed = await tx.catalogItem.findMany({
    where: { id: { in: [...byItem.keys()] }, pricingMode: "FIXED" },
    select: { id: true },
  });
  if (fixed.length) throw Validation("بنود بسعر مقطوع مالهاش مكونات", [{ message: "FIXED_NO_BOM" }]);
  for (const [itemId, rows] of byItem) {
    await tx.itemComponent.deleteMany({ where: { itemId } });
    await tx.itemComponent.createMany({
      data: rows.map((r, i) => ({
        itemId,
        materialId: r.v.material!,
        qtyPerUnit: D(r.v.qtyPerUnit!),
        wastePct: r.v.wastePct ? D(r.v.wastePct) : null,
        sortOrder: i,
      })),
    });
    await tx.catalogItem.update({ where: { id: itemId }, data: { revision: { increment: 1 } } });
  }
}
