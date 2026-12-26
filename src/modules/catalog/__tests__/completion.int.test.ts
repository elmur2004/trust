import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { searchKeyOf } from "@/lib/arabic";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { todayCairo } from "@/lib/time";
import { buildBrickCatalog } from "@/test/fixtures/catalog";
import { buildUser } from "@/test/fixtures/users";
import { exportCatalog } from "../export";
import { autoMap, mapRows, readSheet, type ImportKind } from "../import/parse";
import { runImport } from "../import/service";
import {
  contractorRates,
  contractorsFor,
  getItem,
  laborMatrix,
  listCategories,
  listItems,
  listMaterials,
  searchItems,
} from "../repo";
import * as svc from "../service";

const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return 200;
  } catch (e) {
    return toProblem(e).status;
  }
};

async function sheetOf(rows: unknown[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  for (const r of rows) ws.addRow(r);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

async function importBuffer(ctx: Ctx, kind: ImportKind, buf: ArrayBuffer, commit: boolean) {
  const sheet = await readSheet(buf);
  const parsed = mapRows(kind, sheet, autoMap(kind, sheet.headers));
  return runImport(ctx, {
    kind,
    rows: parsed.rows,
    parseErrors: parsed.errors,
    totalRows: sheet.rows.length,
    commit,
    validOnly: false,
  });
}
const importRows = async (ctx: Ctx, kind: ImportKind, rows: unknown[][], commit = true) =>
  importBuffer(ctx, kind, await sheetOf(rows), commit);

describe("catalog completion (real Postgres)", () => {
  let manager: Ctx;
  let accountant: Ctx;
  let engineer: Ctx;
  let cat: Awaited<ReturnType<typeof buildBrickCatalog>>;
  const day = new Date("2026-01-01T00:00:00Z");

  const mkItem = (nameAr: string, extra: Record<string, unknown> = {}) =>
    db.catalogItem.create({
      data: {
        nameAr,
        categoryId: cat.category.id,
        unitId: cat.units.m2!,
        searchKey: searchKeyOf(nameAr),
        ...extra,
      },
    });
  const mkSupplier = (name: string) => db.supplier.create({ data: { name, searchKey: searchKeyOf(name) } });

  beforeAll(async () => {
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    accountant = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    engineer = { userId: (await buildUser(db, { role: "SITE_ENGINEER" })).id, role: "SITE_ENGINEER", projectIds: [] };
    cat = await buildBrickCatalog(db);
  });

  it("archived items are hidden, shown on demand, and restorable", async () => {
    const it0 = await mkItem(`مؤرشف ${cat.tag}`);
    await svc.setActive(manager, "item", { id: it0.id, active: false });
    const ids = async (archived?: boolean) =>
      (await listItems(manager, { q: `مؤرشف ${cat.tag}`, page: 1, archived })).rows.map((r) => [r.id, r.isActive]);
    expect(await ids()).toEqual([]);
    expect(await ids(true)).toEqual([[it0.id, false]]);
    await svc.setActive(manager, "item", { id: it0.id, active: true });
    expect(await ids()).toEqual([[it0.id, true]]);
  });

  it("related items: set, replace, refuse self / duplicate / archived, audited", async () => {
    const parent = await mkItem(`بلاط ${cat.tag}`);
    const child = await mkItem(`وزر ${cat.tag}`);
    const dead = await mkItem(`ميت ${cat.tag}`, { isActive: false });
    const set = (bundles: { childItemId: string; qtyRatio: string }[]) =>
      svc.setItemBundles(manager, { itemId: parent.id, bundles });

    await set([{ childItemId: child.id, qtyRatio: "0.4" }]);
    expect((await getItem(manager, parent.id))!.bundles).toEqual([
      expect.objectContaining({ childItemId: child.id, qtyRatio: "0.4", childActive: true }),
    ]);
    expect(await status(set([{ childItemId: parent.id, qtyRatio: "1" }]))).toBe(422);
    expect(await status(set([{ childItemId: dead.id, qtyRatio: "1" }]))).toBe(422);
    const dup = { childItemId: child.id, qtyRatio: "1" };
    const { setBundlesInput } = await import("../schema");
    expect(setBundlesInput.safeParse({ itemId: parent.id, bundles: [dup, dup] }).success).toBe(false);
    expect(setBundlesInput.safeParse({ itemId: parent.id, bundles: [{ ...dup, qtyRatio: "0" }] }).success).toBe(false);
    expect(setBundlesInput.safeParse({ itemId: parent.id, bundles: [{ ...dup, qtyRatio: "0.0001" }] }).success).toBe(
      false,
    );
    expect(await status(svc.setItemBundles(accountant, { itemId: parent.id, bundles: [] }))).toBe(403);
    await set([]);
    expect(await db.itemBundle.count({ where: { parentItemId: parent.id } })).toBe(0);
    expect(await db.auditLog.count({ where: { action: "catalog.item.bundles", entityId: parent.id } })).toBe(2);
  });

  it("labour: override count is per contractor × region, and a contractor's current rates are listed with history", async () => {
    const c = await db.contractor.create({ data: { name: `أحمد ${cat.tag}` } });
    const item = await mkItem(`محارة خاصة ${cat.tag}`);
    for (const [rate, from] of [
      ["70", "2026-01-01"],
      ["80", "2026-02-01"],
      ["999", "2099-01-01"],
    ])
      await svc.addLaborRate(manager, { itemId: item.id, contractorId: c.id, unitRate: rate!, effectiveFrom: from! });
    const { rows } = await laborMatrix(manager, { q: `محارة خاصة ${cat.tag}` });
    expect(rows[0]!.overrides).toBe(1);
    const rates = await contractorRates(manager, c.id);
    expect(rates).toHaveLength(1);
    expect(rates[0]).toMatchObject({ itemId: item.id, regionId: null, rate: "80" });
    expect(rates[0]!.history.map((h) => h.rate)).toEqual(["999", "80", "70"]);
    expect(await status(contractorRates(engineer, c.id))).toBe(403);
  });

  it("supplier name finds its items in the list, the line search and the labour matrix", async () => {
    const s = await mkSupplier(`الأميرة للورق ${cat.tag}`);
    const item = await mkItem(`ورق حائط مستورد ${cat.tag}`, { supplierId: s.id });
    const q = `الاميره ${cat.tag}`;
    expect((await searchItems(manager, { q })).map((i) => i.id)).toEqual([item.id]);
    expect((await searchItems(manager, { q: `مستورد الاميره` })).map((i) => i.id)).toContain(item.id);
    expect((await listItems(manager, { q, page: 1 })).rows.map((r) => r.id)).toEqual([item.id]);
    expect((await searchItems(manager, { q: "", supplierId: s.id })).map((i) => i.id)).toEqual([item.id]);
    expect((await laborMatrix(manager, { q })).rows.map((r) => r.id)).toEqual([item.id]);
  });

  it("contractor picker: those with a rate for the item and region first, with the rate", async () => {
    const item = await mkItem(`بياض ${cat.tag}`);
    const [a, b, c] = await Promise.all(
      ["أ", "ب", "ج"].map((n) => db.contractor.create({ data: { name: `${n} مقاول ${cat.tag}` } })),
    );
    const other = await db.region.create({ data: { nameAr: `تانية ${cat.tag}` } });
    await db.laborRate.create({
      data: { itemId: item.id, contractorId: b!.id, regionId: cat.region.id, unitRate: "60", effectiveFrom: day },
    });
    await db.laborRate.create({
      data: { itemId: item.id, contractorId: c!.id, regionId: other.id, unitRate: "10", effectiveFrom: day },
    });
    const rows = await contractorsFor(manager, { itemId: item.id, regionId: cat.region.id });
    expect(rows[0]).toMatchObject({ id: b!.id, hasRate: true, rate: "60" });
    // c only has a rate for another region
    expect(rows.find((r) => r.id === c!.id)).toMatchObject({ hasRate: false, rate: null });
    expect(rows.findIndex((r) => r.id === a!.id)).toBeGreaterThan(0);
  });

  it("bulk +% on fixed prices: preview, apply once, audited per item, stale preview refused", async () => {
    const mk = (n: string, price: string) => mkItem(`${n} ${cat.tag}`, { pricingMode: "FIXED", fixedUnitPrice: price });
    const x = await mk("شيش أول", "100");
    const y = await mk("شيش تاني", "33.3333");
    const preview = await svc.previewFixedPrices(manager, { q: "شيش", pct: "10" });
    expect(preview.map((p) => [p.id, p.from, p.to]).sort()).toEqual(
      [
        [x.id, "100", "110"],
        [y.id, "33.3333", "36.6666"],
      ].sort(),
    );
    const input = {
      clientMutationId: randomUUID(),
      pct: "10",
      items: preview.map((p) => ({ id: p.id, from: p.from })),
    };
    expect(await status(svc.bulkAdjustFixedPrices(accountant, input))).toBe(403);
    expect((await svc.bulkAdjustFixedPrices(manager, input)).created).toBe(2);
    expect((await svc.bulkAdjustFixedPrices(manager, input)).created).toBe(2);
    const after = await db.catalogItem.findUniqueOrThrow({ where: { id: x.id } });
    expect([after.fixedUnitPrice!.toString(), after.revision]).toEqual(["110", 2]);
    const logs = await db.auditLog.findMany({ where: { action: "catalog.item.fixedPrice", entityId: x.id } });
    expect(logs).toHaveLength(1);
    expect(logs[0]!.before).toEqual({ fixedUnitPrice: "100" });
    expect(await status(svc.bulkAdjustFixedPrices(manager, { ...input, clientMutationId: randomUUID() }))).toBe(409);
  });

  it("an item keeps its archived supplier, category and unit, but cannot take new archived ones", async () => {
    const s = await mkSupplier(`مورد قديم ${cat.tag}`);
    const category = await db.itemCategory.create({ data: { nameAr: `قسم قديم ${cat.tag}` } });
    const item = await mkItem(`بند بمورد قديم ${cat.tag}`, { supplierId: s.id, categoryId: category.id });
    await svc.setActive(manager, "supplier", { id: s.id, active: false });
    await svc.setActive(manager, "category", { id: category.id, active: false });
    const base = {
      id: item.id,
      revision: item.revision,
      nameAr: "اسم جديد",
      categoryId: category.id,
      unitId: cat.units.m2!,
      supplierId: s.id,
      pricingMode: "BOM_PLUS_LABOR" as const,
      descriptionEn: "English text",
    };
    await svc.saveItem(manager, base);
    const saved = await getItem(manager, item.id);
    expect(saved).toMatchObject({ supplierId: s.id, categoryId: category.id, descriptionEn: "English text" });
    const other = await mkSupplier(`مورد مؤرشف ${cat.tag}`);
    await svc.setActive(manager, "supplier", { id: other.id, active: false });
    expect(await status(svc.saveItem(manager, { ...base, supplierId: other.id }))).toBe(422);
  });

  it("labour matrix and category counts include subsections; counts follow the archived switch", async () => {
    const top = await db.itemCategory.create({ data: { nameAr: `رئيسي ${cat.tag}` } });
    const sub = await db.itemCategory.create({ data: { nameAr: `فرعي ${cat.tag}`, parentId: top.id } });
    await mkItem(`تحت الفرعي ${cat.tag}`, { categoryId: sub.id });
    await mkItem(`تحت الفرعي مؤرشف ${cat.tag}`, { categoryId: sub.id, isActive: false });
    expect((await laborMatrix(manager, { categoryId: top.id })).total).toBe(1);
    const count = async (includeArchivedItems?: boolean) =>
      (await listCategories(manager, { includeArchivedItems })).find((c) => c.id === top.id)!.itemCount;
    expect(await count()).toBe(1);
    expect(await count(true)).toBe(2);
    expect((await listItems(manager, { categoryId: top.id, page: 1 })).total).toBe(1);
  });

  it("materials and labour lists page with a total instead of cutting off", async () => {
    const tag = `صفحات${cat.tag}`;
    for (let i = 0; i < 5; i++) {
      await db.material.create({
        data: { nameAr: `${tag} ${i}`, baseUnitId: cat.units.kg!, searchKey: searchKeyOf(`${tag} ${i}`) },
      });
      await mkItem(`${tag} بند ${i}`);
    }
    const m = await listMaterials(manager, { q: tag, page: 2, pageSize: 2 });
    expect([m.total, m.rows.length, m.pageSize]).toEqual([5, 2, 2]);
    const l = await laborMatrix(manager, { q: tag, page: 3, pageSize: 2 });
    expect([l.total, l.rows.length]).toEqual([5, 1]);
  });

  it("the grid shows the price costing uses and the trend is one region and supplier", async () => {
    const tag = `شبكة${cat.tag}`;
    const s = await mkSupplier(`مورد الشبكة ${cat.tag}`);
    const mat = await db.material.create({
      data: { nameAr: tag, baseUnitId: cat.units.kg!, searchKey: searchKeyOf(tag) },
    });
    const price = (unitPrice: string, from: string, extra: { regionId?: string; supplierId?: string } = {}) =>
      db.materialPrice.create({
        data: { materialId: mat.id, unitPrice, effectiveFrom: new Date(`${from}T00:00:00Z`), ...extra },
      });
    await price("90", "2026-01-01");
    await price("100", "2026-02-01");
    await price("120", "2026-03-01", { supplierId: s.id });
    await price("140", "2026-03-01", { regionId: cat.region.id });
    await price("500", "2099-01-01");
    const row = (await listMaterials(manager, { q: tag })).rows[0]!;
    expect(row.current[""]).toMatchObject({ price: "100", supplierName: null, inherited: false });
    expect(row.current[cat.region.id]).toMatchObject({ price: "140", inherited: false });
    expect(row.history.map((h) => h.price)).toEqual(["90", "100"]);
    const other = await db.region.create({ data: { nameAr: `من غير سعر ${cat.tag}` } });
    const again = (await listMaterials(manager, { q: tag })).rows[0]!;
    expect(again.current[other.id]).toMatchObject({ price: "100", inherited: true });
  });

  it("import converts a purchase-unit price of an existing material to the base unit (preview and commit)", async () => {
    const tag = `M-CNV-${cat.tag}`.toUpperCase();
    const mat = await db.material.create({
      data: {
        code: tag,
        nameAr: `أسمنت تحويل ${cat.tag}`,
        baseUnitId: cat.units.kg!,
        searchKey: searchKeyOf(tag),
        conversions: { create: [{ fromUnitId: cat.units.bag!, toUnitId: cat.units.kg!, factor: "50" }] },
      },
    });
    const header = ["الكود", "اسم الخامة", "الوحدة", "السعر"];
    const bad = await importRows(manager, "materials", [header, [tag, "أسمنت", "طن", 4000]], false);
    expect(bad.errors).toEqual([{ row: 2, column: "unit", code: "IMPORT_NO_CONVERSION" }]);
    expect(await status(importRows(manager, "materials", [header, [tag, "أسمنت", "طن", 4000]]))).toBe(422);

    const dry = await importRows(manager, "materials", [header, [tag, "أسمنت", "شكارة", 100]], false);
    expect([dry.errors.length, dry.converted]).toEqual([0, 1]);
    await importRows(manager, "materials", [header, [tag, "أسمنت", "شكارة", 100]]);
    const rows = await db.materialPrice.findMany({ where: { materialId: mat.id } });
    expect(rows.map((r) => r.unitPrice.toString())).toEqual(["2"]);
    // the same price again adds nothing
    expect((await importRows(manager, "materials", [header, [tag, "أسمنت", "شكارة", 100]])).prices).toBe(0);
  });

  it("BOM re-import keeps the optional flag and waste unless the file says otherwise", async () => {
    const item = await mkItem(`بند مكونات ${cat.tag}`, {
      code: `BOM-${cat.tag}`.toUpperCase(),
      components: {
        create: [{ materialId: cat.materials.water.id, qtyPerUnit: "1", isOptional: true, wastePct: "7" }],
      },
    });
    const water = `مياه ${cat.tag}`;
    await db.material.update({ where: { id: cat.materials.water.id }, data: { searchKey: searchKeyOf(water) } });
    const comp = () => db.itemComponent.findFirstOrThrow({ where: { itemId: item.id } });
    await importRows(manager, "bom", [
      ["البند", "الخامة", "الكمية"],
      [item.code, water, 2],
    ]);
    expect(await comp()).toMatchObject({ isOptional: true });
    expect((await comp()).wastePct!.toString()).toBe("7");
    await importRows(manager, "bom", [
      ["البند", "الخامة", "الكمية", "اختياري"],
      [item.code, water, 2, "لا"],
    ]);
    expect((await comp()).isOptional).toBe(false);
  });

  it("export uses the import's columns: re-importing unchanged adds nothing, an edited price is added", async () => {
    const s = await mkSupplier(`مورد التصدير ${cat.tag}`);
    await db.materialPrice.create({
      data: { materialId: cat.materials.brick.id, regionId: cat.region.id, unitPrice: "3", effectiveFrom: day },
    });
    await db.materialPrice.create({
      data: { materialId: cat.materials.brick.id, supplierId: s.id, unitPrice: "2.75", effectiveFrom: day },
    });
    const sub = await db.itemCategory.create({ data: { nameAr: `مكرر ${cat.tag}`, parentId: cat.category.id } });
    await db.itemCategory.create({ data: { nameAr: `مكرر ${cat.tag}` } });
    const dup = await mkItem(`تحت قسم مكرر ${cat.tag}`, { categoryId: sub.id });
    await db.laborRate.create({
      data: { itemId: cat.item.id, regionId: cat.region.id, unitRate: "95", effectiveFrom: day },
    });
    expect(await status(exportCatalog(engineer, "materials"))).toBe(403);

    for (const kind of ["materials", "items"] as const) {
      const buf = await exportCatalog(accountant, kind);
      const dry = await importBuffer(manager, kind, buf, false);
      expect(dry.errors).toEqual([]);
      expect(dry.create).toBe(0);
      const done = await importBuffer(manager, kind, buf, true);
      expect([done.create, done.prices]).toEqual([0, 0]);
    }
    expect((await db.catalogItem.findUniqueOrThrow({ where: { id: dup.id } })).categoryId).toBe(sub.id);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await exportCatalog(manager, "materials"));
    const ws = wb.worksheets[0]!;
    let edited = 0;
    ws.eachRow((row, n) => {
      if (n > 1 && row.getCell(2).value === cat.materials.brick.nameAr && row.getCell(7).value === cat.region.nameAr) {
        row.getCell(6).value = 3.5;
        edited++;
      }
    });
    expect(edited).toBe(1);
    const done = await importBuffer(manager, "materials", (await wb.xlsx.writeBuffer()) as ArrayBuffer, true);
    expect(done.prices).toBe(1);
    const row = (await listMaterials(manager, { q: cat.tag })).rows.find((r) => r.id === cat.materials.brick.id)!;
    expect(row.current[cat.region.id]).toMatchObject({ price: "3.5", effectiveFrom: todayCairo() });
  });
});
