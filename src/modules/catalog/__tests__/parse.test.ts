import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { autoMap, mapRows, readSheet } from "../import/parse";

async function workbook(rows: unknown[][]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  for (const r of rows) ws.addRow(r);
  const buf = await wb.xlsx.writeBuffer();
  return buf as ArrayBuffer;
}

describe("catalog import — parse", () => {
  it("auto-maps Arabic headers, reads numbers and formulas as exact strings", async () => {
    const buf = await workbook([
      ["الكود", "اسم الخامة", "الوحدة", "الهالك", "السعر", "المنطقة"],
      ["CEM-01", "أسمنت بورتلاندي", "طن", 2, 4000.5, ""],
      ["SND-01", "رمل", "م³", "", { formula: "0.1+0.2", result: 0.30000000000000004 }, "الشروق"],
    ]);
    const sheet = await readSheet(buf);
    const mapping = autoMap("materials", sheet.headers);
    expect(mapping).toMatchObject({ code: 0, nameAr: 1, unit: 2, wastePct: 3, price: 4, region: 5 });
    const { rows, errors } = mapRows("materials", sheet, mapping);
    expect(errors).toEqual([]);
    expect(rows[0]!.v).toMatchObject({
      code: "CEM-01",
      nameAr: "أسمنت بورتلاندي",
      wastePct: "2",
      price: "4000.5",
      region: null,
    });
    expect(rows[1]!.v.price).toBe("0.3");
    expect(rows[1]!.row).toBe(3);
  });

  it("a formula that comes to nothing is 0, one that comes to no text is empty", async () => {
    const sheet = await readSheet(
      await workbook([
        ["name", "unit", "price"],
        ["رمل", { formula: 'IF(1,"","x")', result: "" }, { formula: "1-1", result: 0 }],
        ["زلط", "m3", { formula: "1/0", result: { error: "#DIV/0!" } }],
      ]),
    );
    expect(sheet.rows).toEqual([
      ["رمل", "", "0"],
      ["زلط", "m3", ""],
    ]);
  });

  it("accepts Arabic digits and reports row-level errors with the column", async () => {
    const buf = await workbook([
      ["name", "unit", "price"],
      ["طوب", "pcs", "٢٫٥"],
      ["", "pcs", "3"],
      ["أسمنت", "ton", "abc"],
      ["رمل", "m3", "1.12345"],
    ]);
    const sheet = await readSheet(buf);
    const { rows, errors } = mapRows("materials", sheet, autoMap("materials", sheet.headers));
    expect(rows.map((r) => r.v.nameAr)).toEqual(["طوب"]);
    expect(rows[0]!.v.price).toBe("2.5");
    expect(errors).toEqual([
      { row: 3, column: "nameAr", code: "IMPORT_REQUIRED" },
      { row: 4, column: "price", code: "IMPORT_BAD_NUMBER" },
      { row: 5, column: "price", code: "IMPORT_BAD_NUMBER" }, // 5 dp: rates are Decimal(14,4)
    ]);
  });

  it("a CSV is read as it is written: codes keep their zeros, and a date is taken or refused, never guessed", async () => {
    const text = "code,name,unit,price,date\n00123,أسمنت,ton,4000.5,2026-01-01\n00124,رمل,m3,300,03-04-2026\n";
    const file = new Uint8Array(Buffer.from(text)).buffer;
    const sheet = await readSheet(file, "خامات.csv");
    const { rows, errors } = mapRows("materials", sheet, autoMap("materials", sheet.headers));
    expect(rows.map((r) => [r.v.code, r.v.price, r.v.effectiveFrom])).toEqual([["00123", "4000.5", "2026-01-01"]]);
    // the 3rd of April here, the 4th of March elsewhere
    expect(errors).toEqual([{ row: 3, column: "effectiveFrom", code: "IMPORT_BAD_DATE" }]);
  });

  it("a missing required column is one error on the header row", async () => {
    const sheet = await readSheet(await workbook([["السعر"], ["10"]]));
    expect(mapRows("materials", sheet, autoMap("materials", sheet.headers)).errors).toEqual([
      { row: 1, column: "nameAr", code: "IMPORT_COLUMN_MISSING" },
      { row: 1, column: "unit", code: "IMPORT_COLUMN_MISSING" },
    ]);
  });

  it("items: pricing mode words map to FIXED", async () => {
    const sheet = await readSheet(
      await workbook([
        ["البند", "القسم", "الوحدة", "طريقة التسعير", "سعر مقطوع"],
        ["ورق حائط", "ديكور", "م²", "مقطوع", 450],
        ["محارة", "محارة", "م²", "", ""],
      ]),
    );
    const { rows } = mapRows("items", sheet, autoMap("items", sheet.headers));
    expect(rows.map((r) => r.v.mode)).toEqual(["FIXED", null]);
  });
});

describe("pricing mode cell", () => {
  const modes = async (words: string[]) => {
    const sheet = await readSheet(
      await workbook([["البند", "القسم", "الوحدة", "طريقة التسعير"], ...words.map((w) => ["ب", "ق", "م²", w])]),
    );
    return mapRows("items", sheet, autoMap("items", sheet.headers));
  };

  it("accepts the app's labels in both languages and refuses other words", async () => {
    const ok = await modes(["سعر مقطوع", "Fixed price", "مقطوع", "fixed"]);
    expect(ok.rows.map((r) => r.v.mode)).toEqual(["FIXED", "FIXED", "FIXED", "FIXED"]);
    const bom = await modes(["خامات + مصنعية", "Materials + labour", "materials+labor"]);
    expect(bom.rows.map((r) => r.v.mode)).toEqual(["BOM_PLUS_LABOR", "BOM_PLUS_LABOR", "BOM_PLUS_LABOR"]);
    expect((await modes(["سعر ثابت"])).errors).toEqual([{ row: 2, column: "mode", code: "IMPORT_BAD_VALUE" }]);
  });
});
