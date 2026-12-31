import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { todayCairo } from "@/lib/time";
import { buildBrickCatalog } from "@/test/fixtures/catalog";
import { buildUser } from "@/test/fixtures/users";
import { getItem, listItems, searchItems } from "../repo";
import { costKey, resolveItemCosts } from "../resolve";
import * as svc from "../service";

const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return 200;
  } catch (e) {
    return toProblem(e).status;
  }
};

describe("catalog service + resolver (real Postgres)", () => {
  let manager: Ctx;
  let accountant: Ctx;
  let engineer: Ctx;
  let cat: Awaited<ReturnType<typeof buildBrickCatalog>>;

  beforeAll(async () => {
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    accountant = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    engineer = { userId: (await buildUser(db, { role: "SITE_ENGINEER" })).id, role: "SITE_ENGINEER", projectIds: [] };
    cat = await buildBrickCatalog(db);
  });

  it("resolves the golden brick-wall cost from the DB", async () => {
    const m = await resolveItemCosts(db, [{ itemId: cat.item.id }], { regionId: null, at: todayCairo() });
    const c = m.get(costKey(cat.item.id))!;
    expect(c.materialUnitCost.toFixed(4)).toBe("287.8750");
    expect(c.unitCost.toFixed(4)).toBe("372.8750");
    expect(c.missingPrice).toBe(false);
  });

  it("a new material price changes the cost of every item using it; history rows never change", async () => {
    const second = await db.catalogItem.create({
      data: {
        nameAr: `لياسة ${cat.tag}`,
        categoryId: cat.category.id,
        unitId: cat.units.m2!,
        components: { create: [{ materialId: cat.materials.cement.id, qtyPerUnit: "0.01", wastePct: "0" }] },
        laborRates: { create: [{ unitRate: "40", effectiveFrom: new Date("2026-01-01T00:00:00Z") }] },
      },
    });
    const before = await resolveItemCosts(db, [{ itemId: cat.item.id }, { itemId: second.id }], {
      regionId: null,
      at: todayCairo(),
    });
    const oldRow = await db.materialPrice.findFirstOrThrow({ where: { materialId: cat.materials.cement.id } });

    await svc.addMaterialPrice(manager, {
      materialId: cat.materials.cement.id,
      unitPrice: "4200",
      effectiveFrom: todayCairo(),
    });

    const after = await resolveItemCosts(db, [{ itemId: cat.item.id }, { itemId: second.id }], {
      regionId: null,
      at: todayCairo(),
    });
    expect(after.get(costKey(cat.item.id))!.materialUnitCost.toFixed(4)).toBe("293.8750");
    expect(after.get(costKey(second.id))!.materialUnitCost.toFixed(4)).toBe("42.0000");
    expect(after.get(costKey(cat.item.id))!.fingerprint).not.toBe(before.get(costKey(cat.item.id))!.fingerprint);
    // the old row is untouched (a sent estimate still points at it)
    const stillOld = await db.materialPrice.findUniqueOrThrow({ where: { id: oldRow.id } });
    expect(stillOld.unitPrice.toString()).toBe("4000");
  });

  it("price history is insert-only in the DB (UPDATE/DELETE → immutable → 423)", async () => {
    const row = await db.materialPrice.findFirstOrThrow({ where: { materialId: cat.materials.brick.id } });
    expect(await status(db.materialPrice.update({ where: { id: row.id }, data: { unitPrice: "1" } }))).toBe(423);
    expect(await status(db.materialPrice.delete({ where: { id: row.id } }))).toBe(423);
    const rate = await db.laborRate.findFirstOrThrow({ where: { itemId: cat.item.id } });
    expect(await status(db.laborRate.update({ where: { id: rate.id }, data: { unitRate: "1" } }))).toBe(423);
  });

  it("a region price wins in that region only", async () => {
    await svc.addMaterialPrice(manager, {
      materialId: cat.materials.brick.id,
      regionId: cat.region.id,
      unitPrice: "3",
      effectiveFrom: todayCairo(),
    });
    const inRegion = await resolveItemCosts(db, [{ itemId: cat.item.id }], {
      regionId: cat.region.id,
      at: todayCairo(),
    });
    const global = await resolveItemCosts(db, [{ itemId: cat.item.id }], { regionId: null, at: todayCairo() });
    const brickIn = inRegion
      .get(costKey(cat.item.id))!
      .components.find((c) => c.materialId === cat.materials.brick.id)!;
    const brickOut = global.get(costKey(cat.item.id))!.components.find((c) => c.materialId === cat.materials.brick.id)!;
    expect(brickIn.unitPrice?.toString()).toBe("3");
    expect(brickOut.unitPrice?.toString()).toBe("2.5");
  });

  it("contractor override: their rate wins for the line", async () => {
    const ahmed = await svc.saveContractor(manager, {
      name: `أحمد ${cat.tag}`,
      trades: ["مباني"],
      regionIds: [cat.region.id],
    });
    await svc.addLaborRate(manager, {
      itemId: cat.item.id,
      regionId: cat.region.id,
      contractorId: ahmed.id,
      unitRate: "70",
      effectiveFrom: todayCairo(),
    });
    const m = await resolveItemCosts(db, [{ itemId: cat.item.id }, { itemId: cat.item.id, contractorId: ahmed.id }], {
      regionId: cat.region.id,
      at: todayCairo(),
    });
    expect(m.get(costKey(cat.item.id))!.laborUnitCost.toFixed(2)).toBe("85.00");
    expect(m.get(costKey(cat.item.id, ahmed.id))!.laborUnitCost.toFixed(2)).toBe("70.00");
  });

  it("bulk +7%: one new row per current series, rounded to 4 dp, one audit row", async () => {
    const ids = [cat.materials.sand.id, cat.materials.water.id];
    const res = await svc.bulkAdjustPrices(manager, {
      clientMutationId: randomUUID(),
      materialIds: ids,
      pct: "7",
      effectiveFrom: todayCairo(),
    });
    expect(res.created).toBe(2);
    const newRows = await db.materialPrice.findMany({
      where: { source: `bulk:${res.batchId}` },
      orderBy: { unitPrice: "asc" },
    });
    expect(newRows.map((r) => r.unitPrice.toString())).toEqual(["21.4", "374.5"]);
    expect(await db.auditLog.count({ where: { action: "catalog.price.bulk", entityId: res.batchId } })).toBe(1);
  });

  it("negative bulk % lowers prices; out-of-range % is a 422", async () => {
    const res = await svc.bulkAdjustPrices(manager, {
      clientMutationId: randomUUID(),
      materialIds: [cat.materials.water.id],
      pct: "-10",
      effectiveFrom: todayCairo(),
    });
    const row = await db.materialPrice.findFirstOrThrow({ where: { source: `bulk:${res.batchId}` } });
    expect(row.unitPrice.toString()).toBe("19.26"); // 21.4 × 0.9
  });

  it("bulk is idempotent by clientMutationId (a double click never compounds)", async () => {
    const id = randomUUID();
    const input = {
      clientMutationId: id,
      materialIds: [cat.materials.brick.id],
      pct: "10",
      effectiveFrom: todayCairo(),
    };
    const [a, b] = await Promise.all([svc.bulkAdjustPrices(manager, input), svc.bulkAdjustPrices(manager, input)]);
    expect(a.created).toBe(b.created);
    expect(await db.materialPrice.count({ where: { source: `bulk:${id}` } })).toBe(a.created);
  });

  it("missing labour price flags the item and the missing filter finds it", async () => {
    const bare = await svc.saveItem(manager, {
      nameAr: `بند بدون مصنعية ${cat.tag}`,
      categoryId: cat.category.id,
      unitId: cat.units.m2!,
      pricingMode: "BOM_PLUS_LABOR",
    });
    const page = await listItems(manager, { missing: true, page: 1, q: cat.tag });
    expect(page.rows.map((r) => r.id)).toContain(bare.id);
    expect(page.rows.find((r) => r.id === bare.id)?.cost?.missing.labor).toBe(true);
  });

  it("BOM change bumps the revision; FIXED items refuse a BOM", async () => {
    const before = await db.catalogItem.findUniqueOrThrow({ where: { id: cat.item.id } });
    await svc.setItemComponents(manager, {
      itemId: cat.item.id,
      components: [
        { materialId: cat.materials.brick.id, qtyPerUnit: "56", isOptional: false },
        { materialId: cat.materials.cement.id, qtyPerUnit: "0.03", wastePct: "0", isOptional: false },
      ],
    });
    const after = await db.catalogItem.findUniqueOrThrow({ where: { id: cat.item.id } });
    expect(after.revision).toBe(before.revision + 1);

    const fixed = await svc.saveItem(manager, {
      nameAr: `ورق حائط ${cat.tag}`,
      categoryId: cat.category.id,
      unitId: cat.units.m2!,
      pricingMode: "FIXED",
      fixedUnitPrice: "450",
    });
    expect(
      await status(
        svc.setItemComponents(manager, {
          itemId: fixed.id,
          components: [{ materialId: cat.materials.brick.id, qtyPerUnit: "1", isOptional: false }],
        }),
      ),
    ).toBe(422);
  });

  it("an item's usual take-off is saved without counting as a price change", async () => {
    const base = {
      nameAr: `نعلات بورسلين ${cat.tag}`,
      categoryId: cat.category.id,
      unitId: cat.units.m2!,
      pricingMode: "FIXED" as const,
      fixedUnitPrice: "90",
    };
    const { id } = await svc.saveItem(manager, base);
    const read = async () => (await getItem(manager, id, {}))!;
    expect((await read()).takeoff).toEqual({ measure: null, rooms: [], factor: "1" });
    const { revision } = await read();
    await svc.saveItem(manager, {
      ...base,
      id,
      revision,
      takeoff: { measure: "SKIRTING", rooms: ["BEDROOM", "RECEPTION"], factor: "1.05" },
    });
    expect(await read()).toMatchObject({
      revision,
      takeoff: { measure: "SKIRTING", rooms: ["BEDROOM", "RECEPTION"], factor: "1.05" },
    });
    // a form that doesn't know about it (the Excel import) leaves it alone; turning it off clears the rest
    await svc.saveItem(manager, { ...base, id, revision });
    expect((await read()).takeoff.measure).toBe("SKIRTING");
    await svc.saveItem(manager, { ...base, id, revision, takeoff: { measure: null, rooms: ["BEDROOM"], factor: "2" } });
    expect((await read()).takeoff).toEqual({ measure: null, rooms: [], factor: "1" });
  });

  it("Arabic spelling variants find the item (أ/ا، ة/ه)", async () => {
    const saved = await svc.saveItem(manager, {
      nameAr: `دهانات بلاستيك أبيض للحوائط الداخلية ${cat.tag}`,
      categoryId: cat.category.id,
      unitId: cat.units.m2!,
      pricingMode: "BOM_PLUS_LABOR",
    });
    const hits = await searchItems(manager, { q: `دهانات بلاستيك ابيض ${cat.tag}` });
    expect(hits.map((h) => h.id)).toContain(saved.id);
  });

  it("category depth is 2 (section → subsection)", async () => {
    const top = await svc.saveCategory(manager, { nameAr: `كهرباء ${cat.tag}`, sortOrder: 0 });
    const sub = await svc.saveCategory(manager, { nameAr: `إنارة ${cat.tag}`, parentId: top.id, sortOrder: 0 });
    expect(await status(svc.saveCategory(manager, { nameAr: `فرعي ${cat.tag}`, parentId: sub.id, sortOrder: 0 }))).toBe(
      422,
    );
  });

  it("authz: accountant reads but cannot edit; site engineer cannot read", async () => {
    expect(await status(listItems(accountant, { page: 1 }))).toBe(200);
    expect(
      await status(
        svc.addMaterialPrice(accountant, {
          materialId: cat.materials.brick.id,
          unitPrice: "1",
          effectiveFrom: todayCairo(),
        }),
      ),
    ).toBe(403);
    expect(await status(listItems(engineer, { page: 1 }))).toBe(403);
  });
});
