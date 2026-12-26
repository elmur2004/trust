import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { searchKeyOf } from "@/lib/arabic";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { addDays, asDbDate, dateOnly, todayCairo } from "@/lib/time";
import { buildBrickCatalog } from "@/test/fixtures/catalog";
import { buildUser } from "@/test/fixtures/users";
import { autoMap, mapRows, readSheet } from "../import/parse";
import { runImport } from "../import/service";
import { getItem, laborMatrix, listItems, listMaterials } from "../repo";
import * as svc from "../service";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    const { body } = toProblem(e);
    return (body.details as { message: string }[] | undefined)?.[0]?.message ?? body.code;
  }
};

async function importItems(ctx: Ctx, rows: unknown[][], commit = true) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  for (const r of rows) ws.addRow(r);
  const sheet = await readSheet((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  const parsed = mapRows("items", sheet, autoMap("items", sheet.headers));
  return runImport(ctx, {
    kind: "items",
    rows: parsed.rows,
    parseErrors: parsed.errors,
    totalRows: sheet.rows.length,
    commit,
    validOnly: false,
  });
}

describe("catalog: review fixes (real Postgres)", () => {
  let manager: Ctx;
  let cat: Awaited<ReturnType<typeof buildBrickCatalog>>;
  const today = todayCairo();
  const soon = addDays(today, 10);
  const later = addDays(today, 40);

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
  const fixedItem = (n: string, price = "100") =>
    mkItem(`${n} ${cat.tag}`, { pricingMode: "FIXED", fixedUnitPrice: price });
  const itemRow = (id: string) => db.catalogItem.findUniqueOrThrow({ where: { id } });
  const form = (i: Awaited<ReturnType<typeof itemRow>>, fixedUnitPrice = i.fixedUnitPrice?.toString()) => ({
    id: i.id,
    revision: i.revision,
    nameAr: i.nameAr,
    categoryId: i.categoryId,
    unitId: i.unitId,
    pricingMode: i.pricingMode,
    fixedUnitPrice,
  });

  beforeAll(async () => {
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    cat = await buildBrickCatalog(db);
  });

  it("import: app labels name the mode, unknown words and stray fixed prices are row errors", async () => {
    const x = await fixedItem("شيش");
    const bom = await mkItem(`محارة ${cat.tag}`);
    const head = ["البند", "القسم", "الوحدة", "طريقة التسعير", "السعر المقطوع"];
    const row = (name: string, mode: string, price: unknown) => [name, cat.category.nameAr, "م²", mode, price];

    const bad = await importItems(
      manager,
      [head, row(x.nameAr, "سعر ثابت", 450), row(bom.nameAr, "", 450), row(`جديد ${cat.tag}`, "خامات + مصنعية", 9)],
      false,
    );
    expect(bad.errors.map((e) => [e.row, e.column, e.code])).toEqual([
      [2, "mode", "IMPORT_BAD_VALUE"],
      [3, "fixedPrice", "FIXED_PRICE_ONLY_FIXED"],
      [4, "fixedPrice", "FIXED_PRICE_ONLY_FIXED"],
    ]);

    await importItems(manager, [head, row(x.nameAr, "Fixed price", 450), row(`ورق ${cat.tag}`, "", 70)]);
    expect((await itemRow(x.id)).fixedUnitPrice!.toString()).toBe("450");
    const paper = await db.catalogItem.findFirstOrThrow({ where: { nameAr: `ورق ${cat.tag}` } });
    expect([paper.pricingMode, paper.fixedUnitPrice!.toString()]).toEqual(["FIXED", "70"]);
    // no mode column: the item keeps its mode and price
    await importItems(manager, [
      ["البند", "القسم", "الوحدة"],
      [x.nameAr, cat.category.nameAr, "م²"],
    ]);
    expect((await itemRow(x.id)).fixedUnitPrice!.toString()).toBe("450");
    // saying it is priced by materials is the only way an import clears the price
    await importItems(manager, [head, row(x.nameAr, "Materials + labour", "")]);
    const after = await itemRow(x.id);
    expect([after.pricingMode, after.fixedUnitPrice]).toEqual(["BOM_PLUS_LABOR", null]);
  });

  it("a form opened before a bulk raise cannot put the old fixed price back", async () => {
    const x = await fixedItem("باب");
    const opened = await itemRow(x.id);
    await svc.bulkAdjustFixedPrices(manager, {
      clientMutationId: randomUUID(),
      pct: "10",
      items: [{ id: x.id, from: "100" }],
    });
    expect(await code(svc.saveItem(manager, form(opened)))).toBe("ITEM_STALE");
    expect((await itemRow(x.id)).fixedUnitPrice!.toString()).toBe("110");
    expect(await code(svc.saveItem(manager, form(await itemRow(x.id), "120")))).toBe("OK");
  });

  /** Another transaction changes the price and holds the row while `during` runs: it must wait, then see it. */
  async function whileChanging(id: string, during: () => Promise<string>) {
    let result!: Promise<string>;
    await db.$transaction(async (tx) => {
      await tx.catalogItem.update({ where: { id }, data: { fixedUnitPrice: "150", revision: { increment: 1 } } });
      result = during();
      await new Promise((r) => setTimeout(r, 700));
    });
    return result;
  }

  it("save and bulk raise wait for a price change in progress instead of overwriting it", async () => {
    const x = await fixedItem("شباك");
    const opened = await itemRow(x.id);
    expect(await whileChanging(x.id, () => code(svc.saveItem(manager, form(opened))))).toBe("ITEM_STALE");
    const y = await fixedItem("درابزين");
    const raise = () =>
      code(
        svc.bulkAdjustFixedPrices(manager, {
          clientMutationId: randomUUID(),
          pct: "10",
          items: [{ id: y.id, from: "100" }],
        }),
      );
    expect(await whileChanging(y.id, raise)).toBe("PRICES_CHANGED");
    expect((await itemRow(y.id)).fixedUnitPrice!.toString()).toBe("150");
  });

  const material = (name: string) =>
    db.material.create({
      data: { nameAr: `${name} ${cat.tag}`, baseUnitId: cat.units.ton!, searchKey: searchKeyOf(name, cat.tag) },
    });
  const price = (materialId: string, unitPrice: string, from: string) =>
    svc.addMaterialPrice(manager, { materialId, unitPrice, effectiveFrom: from });
  const rowsOn = async (materialId: string, date: string) =>
    (
      await db.materialPrice.findMany({
        where: { materialId, effectiveFrom: asDbDate(date) },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      })
    ).map((r) => r.unitPrice.toString());
  const cell = async (materialId: string) => {
    const r = (await listMaterials(manager, { q: cat.tag })).rows.find((m) => m.id === materialId)!;
    return { current: r.current[""]?.price, next: r.scheduled[""] };
  };

  it("a price from today says which later prices exist and writes there only when asked", async () => {
    const m = await material("جبس");
    expect((await price(m.id, "100", today)).later).toEqual([]);
    await price(m.id, "107", soon);
    expect(await cell(m.id)).toEqual({ current: "100", next: { price: "107", effectiveFrom: soon } });
    const added = await price(m.id, "150", today);
    expect(added.later).toEqual([{ effectiveFrom: soon, value: "107" }]);
    expect(await rowsOn(m.id, soon)).toEqual(["107"]);
    await svc.applyPriceToLater(manager, { id: added.id });
    await svc.applyPriceToLater(manager, { id: added.id });
    expect(await rowsOn(m.id, soon)).toEqual(["150", "107"]);
    expect(await cell(m.id)).toEqual({ current: "150", next: undefined });
  });

  it("bulk prices count the scheduled ones and raise them only when ticked", async () => {
    const a = await material("سن");
    const b = await material("ظلط");
    await price(a.id, "100", today);
    await price(a.id, "200", soon);
    await price(b.id, "10", today);
    const input = { materialIds: [a.id, b.id], effectiveFrom: today };
    expect(await svc.previewBulkPrices(manager, input)).toEqual({ series: 2, scheduled: 1 });
    const off = await svc.bulkAdjustPrices(manager, { ...input, clientMutationId: randomUUID(), pct: "10" });
    expect(off.created).toBe(2);
    expect(await rowsOn(a.id, soon)).toEqual(["200"]);
    const on = await svc.bulkAdjustPrices(manager, {
      ...input,
      clientMutationId: randomUUID(),
      pct: "10",
      includeLater: true,
    });
    expect(on.created).toBe(3);
    expect(await rowsOn(a.id, soon)).toEqual(["220", "200"]);
  });

  it("labour rates follow the same rule: warn, apply on request, and bulk with the tick", async () => {
    const i = await mkItem(`لياسة ${cat.tag}`);
    const rate = (unitRate: string, from: string) =>
      svc.addLaborRate(manager, { itemId: i.id, unitRate, effectiveFrom: from });
    await rate("80", today);
    await rate("90", later);
    const added = await rate("100", today);
    expect(added.later).toEqual([{ effectiveFrom: later, value: "90" }]);
    const matrix = async () => (await laborMatrix(manager, { q: `لياسة ${cat.tag}` })).rows[0]!;
    expect((await matrix()).scheduled[""]).toEqual({ rate: "90", effectiveFrom: later });
    const input = { itemIds: [i.id], effectiveFrom: today };
    expect(await svc.previewBulkLabor(manager, input)).toEqual({ series: 1, scheduled: 1 });
    await svc.bulkAdjustLaborRates(manager, {
      ...input,
      clientMutationId: randomUUID(),
      pct: "10",
      includeLater: true,
    });
    expect((await matrix()).scheduled[""]).toEqual({ rate: "99", effectiveFrom: later });
    const last = await rate("130", today);
    await svc.applyRateToLater(manager, { id: last.id });
    expect((await matrix()).scheduled[""]).toBeUndefined();
    const detail = (await getItem(manager, i.id))!;
    expect(detail.laborRates.filter((r) => r.effectiveFrom === dateOnly(asDbDate(later)))[0]!.unitRate).toBe("130");
  });

  it("items with the same name page without repeating or skipping", async () => {
    const name = `مكرر ${cat.tag}`;
    await db.catalogItem.createMany({
      data: Array.from({ length: 120 }, () => ({
        nameAr: name,
        categoryId: cat.category.id,
        unitId: cat.units.m2!,
        searchKey: searchKeyOf(name),
      })),
    });
    const ids: string[] = [];
    for (const page of [1, 2, 3]) ids.push(...(await listItems(manager, { q: name, page })).rows.map((r) => r.id));
    expect(ids).toEqual([...ids].sort());
    expect(new Set(ids).size).toBe(120);
  });
});
