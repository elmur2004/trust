import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { ensureUnits } from "@/test/fixtures/catalog";
import { buildUser } from "@/test/fixtures/users";
import { autoMap, mapRows, readSheet, type ImportKind } from "../import/parse";
import { runImport } from "../import/service";

async function sheetOf(rows: unknown[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  for (const r of rows) ws.addRow(r);
  return readSheet((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

async function importRows(
  ctx: Ctx,
  kind: ImportKind,
  rows: unknown[][],
  opts: { commit: boolean; validOnly?: boolean },
) {
  const sheet = await sheetOf(rows);
  const parsed = mapRows(kind, sheet, autoMap(kind, sheet.headers));
  return runImport(ctx, {
    kind,
    rows: parsed.rows,
    parseErrors: parsed.errors,
    totalRows: sheet.rows.length,
    commit: opts.commit,
    validOnly: opts.validOnly ?? false,
  });
}

describe("catalog import (real Postgres)", () => {
  let manager: Ctx;
  beforeAll(async () => {
    await ensureUnits(db);
    await db.region.upsert({ where: { nameAr: "الشروق" }, update: {}, create: { nameAr: "الشروق" } });
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
  });

  it("500 items: dry run + commit under 10 s, row-level errors block the commit unless validOnly", async () => {
    const header = ["الكود", "البند", "القسم", "الوحدة", "المصنعية", "المنطقة"];
    const rows: unknown[][] = [header];
    for (let i = 1; i <= 500; i++)
      rows.push([
        `IT-${i}`,
        `بند تجريبي رقم ${i}`,
        i % 2 ? "محارة" : "دهانات",
        "م²",
        40 + (i % 7),
        i % 3 ? "" : "الشروق",
      ]);
    rows[17] = ["IT-17", "بند غلط", "محارة", "وحدة مش موجودة", 40, ""];
    rows[240] = ["IT-240", "بند غلط ٢", "محارة", "م²", "abc", ""];

    const t0 = performance.now();
    const dry = await importRows(manager, "items", rows, { commit: false });
    expect(dry.errors.map((e) => [e.row, e.column])).toEqual([
      [18, "unit"],
      [241, "laborRate"],
    ]);
    expect(dry.validRows).toBe(498);
    expect(dry.createCategories.sort()).toEqual(["دهانات", "محارة"]);

    const refused = await importRows(manager, "items", rows, { commit: true }).catch((e) => toProblem(e).status);
    expect(refused).toBe(422);
    expect(await db.catalogItem.count({ where: { code: { startsWith: "IT-" } } })).toBe(0);

    const done = await importRows(manager, "items", rows, { commit: true, validOnly: true });
    expect(done.committed).toBe(true);
    expect(performance.now() - t0).toBeLessThan(10_000);
    expect(await db.catalogItem.count({ where: { code: { startsWith: "IT-" } } })).toBe(498);
    expect(await db.laborRate.count({ where: { item: { code: { startsWith: "IT-" } } } })).toBe(498);
    expect(await db.auditLog.count({ where: { action: "catalog.import" } })).toBeGreaterThan(0);
  }, 30_000);

  it("re-importing the same file adds no new labour rows (idempotent prices)", async () => {
    const rows = [
      ["الكود", "البند", "القسم", "الوحدة", "المصنعية"],
      ["RE-1", "بند إعادة", "محارة", "م²", 55],
    ];
    await importRows(manager, "items", rows, { commit: true });
    await importRows(manager, "items", rows, { commit: true });
    expect(await db.laborRate.count({ where: { item: { code: "RE-1" } } })).toBe(1);
  });

  it("materials with prices, then a BOM import that refers to them", async () => {
    await importRows(
      manager,
      "materials",
      [
        ["الكود", "اسم الخامة", "الوحدة", "الهالك", "السعر"],
        ["M-BRK", "طوب أحمر استيراد", "عدد", 5, 2.5],
        ["M-CEM", "أسمنت استيراد", "طن", 0, 4000],
      ],
      { commit: true },
    );
    await importRows(
      manager,
      "items",
      [
        ["الكود", "البند", "القسم", "الوحدة", "المصنعية"],
        ["B-WALL", "مباني استيراد", "مباني", "م²", 85],
      ],
      { commit: true },
    );
    const header = ["البند", "الخامة", "الكمية", "الهالك"];
    const bad = await importRows(
      manager,
      "bom",
      [header, ["B-WALL", "M-BRK", 55, ""], ["B-WALL", "M-CEM", 0.03, 0], ["B-WALL", "خامة مش موجودة", 1, ""]],
      { commit: false },
    );
    expect(bad.errors).toEqual([{ row: 4, column: "material", code: "IMPORT_UNKNOWN_MATERIAL" }]);
    // a BOM is replaced whole: an item with an error row is skipped even with validOnly
    expect(bad.validRows).toBe(0);
    await importRows(manager, "bom", [header, ["B-WALL", "M-BRK", 55, ""], ["B-WALL", "M-CEM", 0.03, 0]], {
      commit: true,
    });
    const item = await db.catalogItem.findFirstOrThrow({ where: { code: "B-WALL" }, include: { components: true } });
    expect(item.components).toHaveLength(2);
    expect(item.revision).toBe(2);
  });

  it("percent-formatted waste cells import as percents; future-dated prices are not re-inserted", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Sheet1");
    ws.addRow(["الكود", "اسم الخامة", "الوحدة", "الهالك", "السعر", "التاريخ"]);
    const r = ws.addRow(["M-PCT", "خامة بنسبة", "كجم", 0.05, 12, "2099-01-01"]);
    r.getCell(4).numFmt = "0%";
    const buf = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
    const run = async () => {
      const sheet = await readSheet(buf);
      const parsed = mapRows("materials", sheet, autoMap("materials", sheet.headers));
      return runImport(manager, {
        kind: "materials",
        rows: parsed.rows,
        parseErrors: parsed.errors,
        totalRows: 1,
        commit: true,
        validOnly: false,
      });
    };
    await run();
    const second = await run();
    expect(second.prices).toBe(0);
    const m = await db.material.findFirstOrThrow({ where: { code: "M-PCT" }, include: { prices: true } });
    expect(m.defaultWastePct.toString()).toBe("5");
    expect(m.prices).toHaveLength(1);
  });

  it("two concurrent commits of the same file create each row once", async () => {
    const rows = [
      ["الكود", "اسم الخامة", "الوحدة", "السعر"],
      ["M-RACE", "خامة سباق", "كجم", 10],
    ];
    await Promise.all([
      importRows(manager, "materials", rows, { commit: true }),
      importRows(manager, "materials", rows, { commit: true }),
    ]);
    expect(await db.material.count({ where: { code: "M-RACE" } })).toBe(1);
    expect(await db.materialPrice.count({ where: { material: { code: "M-RACE" } } })).toBe(1);
  });

  it("only catalog editors can import", async () => {
    const acc: Ctx = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    const s = await importRows(acc, "items", [["البند"], ["x"]], { commit: false }).catch((e) => toProblem(e).status);
    expect(s).toBe(403);
  });
});
