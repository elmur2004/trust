/** Reading an estimate out of an office's own Excel sheet (layout of the revised-estimate workbook of 2026-12-27). */
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { findTable, lineUnit, parseEstimate, readWorkbook, unitOf } from "../import/parse";

const UNITS = [
  { code: "m2", nameAr: "م²" },
  { code: "lm", nameAr: "م.ط" },
  { code: "pcs", nameAr: "عدد" },
  { code: "lumpsum", nameAr: "مقطوعية" },
];

const REVISED = [
  ["المقايسة المعدلة — شقة تجريبية"],
  ["ملاحظة طويلة عن طريقة الحساب"],
  [],
  [
    "م",
    "البند",
    "الوحدة",
    "قيمة مقايسة TRUST",
    "مفتاح الفواتير",
    "توريد المالك (فواتير)",
    "الكمية",
    "فئة المقاول (تركيب / توريد وتركيب)",
    "أعمال المقاول",
    "الإجمالي",
    "ملاحظات",
  ],
  ["1 — أعمال النحاتة وتجهيز الموقع"],
  ["1.1", "فك شبابيك قديمة (مقطوعية)", "مقطوعية", "5000", "", "0", "1", "2000", "2000", "2000", "مستهدف"],
  ["4 — أعمال البياض (المحارة)"],
  [
    "4.1",
    "بياض داخلي للحوائط",
    "م²",
    "103700",
    "",
    "0",
    "271",
    "240",
    "65040",
    "65040",
    "بخصم الفتحات",
    "مراجعة حصر الحوائط",
    "38660",
  ],
  ["4.3", "نظافة بعد المحارة (مقطوعية)", "مقطوعية", "3000", "", "0", "0", "0", "0", "0"],
  ["10 — أعمال الأرضيات"],
  ["10.1", "أرضيات بورسلين 120×60", "م²", "114800", "FLOOR", "30419.4497", "62.94", "250", "15735", "46154.4497", ""],
  ["", "إجمالي البنود", "", "", "", "30419.45", "", "", "82775", "113194.45"],
  ["", "نسبة الإشراف", "", "", "", "", "", "0.15", "", "16979"],
];

describe("finding the table and reading it", () => {
  const table = findTable(REVISED)!;
  it("skips the titles above, and knows the columns by their headings", () => {
    expect(table.headerRow).toBe(3);
    expect(table.columns).toEqual({ item: 1, unit: 2, qty: 6, rate: 7, note: 10, clientMaterials: 5, total: 9 });
  });
  it("sections, lines and what was left out", () => {
    const p = parseEstimate(REVISED, table, UNITS);
    expect(p.lines.map((l) => [l.row, l.section, l.description, l.unitCode, l.qty, l.rate])).toEqual([
      [6, "أعمال النحاتة وتجهيز الموقع", "فك شبابيك قديمة (مقطوعية)", "lumpsum", "1", "2000"],
      [8, "أعمال البياض (المحارة)", "بياض داخلي للحوائط", "m2", "271", "240"],
      [9, "أعمال البياض (المحارة)", "نظافة بعد المحارة (مقطوعية)", "lumpsum", "0", "0"],
      [11, "أعمال الأرضيات", "أرضيات بورسلين 120×60", "m2", "62.94", "250"],
    ]);
    expect(p.lines[1]!.note).toBe("بخصم الفتحات");
    expect(p.lines[3]!.clientMaterials).toBe("30419.45");
    // its total holds the client's own materials as well: nothing to warn about
    expect(p.lines.every((l) => l.sheetTotal === null)).toBe(true);
    // the totals and the supervision row are not lines
    expect(p.skipped.map((s) => [s.row, s.reason])).toEqual([
      [12, "summary"],
      [13, "summary"],
    ]);
  });
});

describe("other layouts", () => {
  it("the company's own PDF layout, Arabic digits, a lump sum with its value only", () => {
    const rows = [
      ["م", "بيـان الأعمـــال", "الوحدة", "الكمية", "الفئة", "إجمالي", "ملاحظات"],
      ["1", "أولاً : أعمال السباكة", "", "", "", "", ""],
      ["1", "تأسيس مواسير التغذية", "نقطة", "١٤", "٦٥٠", "٩١٠٠", ""],
      ["2", "تأسيس الصرف", "مقطوعية", "", "", "30000", ""],
      ["", "إجمالي أعمال السباكة", "", "", "", "39100", ""],
    ];
    const p = parseEstimate(rows, findTable(rows)!, UNITS);
    expect(p.lines.map((l) => [l.section, l.unitCode, l.qty, l.rate])).toEqual([
      ["أعمال السباكة", null, "14", "650"],
      ["أعمال السباكة", "lumpsum", "1", "30000"],
    ]);
    // a word that is no unit here is asked about, then mapped
    expect(p.unknownUnits).toEqual(["نقطة"]);
    const mapped = parseEstimate(rows, findTable(rows)!, UNITS, { نقطة: "pcs" });
    expect(mapped.lines[0]!.unitCode).toBe("pcs");
    expect(mapped.unknownUnits).toEqual([]);
  });

  it("a number cell that holds text is reported, not guessed; a sheet with no table is null", () => {
    const rows = [
      ["البند", "الوحدة", "الكمية", "السعر"],
      ["مباني", "م²", "حسب الطبيعة", "430"],
      ["", "م²", "3", "430"],
      // a telephone number that slipped a cell: past what a quantity or a price can be
      ["محارة", "م²", "01012345678", "430"],
      ["دهان", "م²", "3", "01012345678"],
    ];
    const p = parseEstimate(rows, findTable(rows)!, UNITS);
    expect(p.lines).toEqual([]);
    expect(p.skipped.map((s) => s.reason)).toEqual(["badNumber", "noName", "badNumber", "badNumber"]);
    expect(findTable([["ملخص"], ["البيان", "القيمة"]])).toBeNull();
  });

  it("a name with a total only is said to have been read as a section, unless its lines add up to it", () => {
    const rows = [
      ["البند", "الوحدة", "الكمية", "السعر", "الإجمالي"],
      ["أعمال المباني", "", "", "", "860"],
      ["مباني", "م²", "2", "430", "860"],
      ["نقل مخلفات", "–", "–", "–", "5000"],
      ["نقل المخلفات", "", "", "", "5000"],
      ["دهانات", "م²", "3", "100", "300"],
    ];
    const p = parseEstimate(rows, findTable(rows)!, UNITS);
    expect(p.lines.map((l) => [l.section, l.description])).toEqual([
      ["أعمال المباني", "مباني"],
      ["نقل المخلفات", "دهانات"],
    ]);
    expect(p.skipped.map((s) => [s.row, s.reason])).toEqual([
      [4, "badNumber"],
      [5, "totalOnly"],
    ]);
  });

  it("no quantity but a price and a total: the quantity is what the total says; a total that disagrees is shown", () => {
    const rows = [
      ["البند", "الوحدة", "الكمية", "السعر", "الإجمالي"],
      ["محارة", "م²", "", "500", "5000"],
      ["دهانات", "م²", "10", "90", "950"],
      ["سيراميك", "م²", "3", "33.335", "100"],
    ];
    const p = parseEstimate(rows, findTable(rows)!, UNITS);
    expect(p.lines.map((l) => [l.qty, l.rate, l.sheetTotal])).toEqual([
      ["10", "500", null],
      ["10", "90", "950"],
      ["3", "33.335", null],
    ]);
  });

  it("our own export names the client's materials with «على»", () => {
    expect(findTable([["البند", "الوحدة", "الكمية", "السعر", "خامات على العميل"]])!.columns.clientMaterials).toBe(4);
  });

  it("knows the usual spellings of units", () => {
    expect(
      ["م2", "م²", "متر مربع", "م.ط", "عدد", "قطعة", "مقطوعية", "بالمقطوعية", "كوب", ""].map((u) => unitOf(u, UNITS)),
    ).toEqual(["m2", "m2", "m2", "lm", "pcs", "pcs", "lumpsum", "lumpsum", null, null]);
  });

  it("an item's own words settle a unit the column leaves open, and nothing else", () => {
    const units = [...UNITS, { code: "m3", nameAr: "م³" }];
    const by = (cell: string, words: string, qty = "5") => lineUnit(cell, words, qty, units);
    expect(by("", "بالمتر المسطح توريد وتركيب سيراميك")).toBe("m2");
    expect(by("م", "بالمتر الطولي توريد كرانيش")).toBe("lm");
    expect(by("مقطوعية", "بالمتر المسطح أسقف جبس بورد", "48.5")).toBe("m2"); // 48.5 lump sums
    expect(by("مقطوعية", "بالمتر المسطح أسقف جبس بورد", "1")).toBe("lumpsum");
    expect(by("م3", "بالمتر المسطح باركيه")).toBe("m2");
    expect(by("عدد", "بالمتر المسطح باركيه")).toBe("pcs"); // clear as written
    expect(by("", "توريد باركيه")).toBeNull();
    expect(["مقط", "بالعدد"].map((u) => unitOf(u, units))).toEqual(["lumpsum", "pcs"]);
  });

  it("sections counted in words past ten, and the parts inside one", () => {
    const rows = [
      ["البند", "الوحدة", "الكمية", "الفئة"],
      ["ثانياً : أعمال المباني"],
      ["مباني نصف طوبة", "م²", "10", "400"],
      ["الحادي عشر - أعمال الكهرباء"],
      ["A : أعمال تأسيس الكهرباء"],
      ["نقطة إنارة", "عدد", "10", "300"],
      ["أحد عشر : أعمال السباكة"],
      ["ب- الدور الأول"],
      ["نقطة سباكة", "عدد", "4", "900"],
      ["عشرون: أعمال النظافة"],
      ["نظافة نهائية", "مقطوعية", "1", "3000"],
    ];
    expect(parseEstimate(rows, findTable(rows)!, UNITS).lines.map((l) => l.section)).toEqual([
      "أعمال المباني",
      "أعمال تأسيس الكهرباء",
      "أعمال السباكة · الدور الأول",
      "أعمال النظافة",
    ]);
  });

  it("says which tabs are hidden in Excel", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("المقايسة").addRow(["البند"]);
    wb.addWorksheet("مشروع قديم", { state: "hidden" }).addRow(["البند"]);
    const sheets = await readWorkbook((await wb.xlsx.writeBuffer()) as ArrayBuffer, "a.xlsx");
    expect(sheets.map((s) => [s.name, s.hidden])).toEqual([
      ["المقايسة", false],
      ["مشروع قديم", true],
    ]);
  });

  it("marks the lines nobody sees in Excel: a hidden row, and one squeezed to a hair", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("مقايسة");
    ws.addRows([
      ["البند", "الوحدة", "الكمية", "الفئة", "الإجمالي"],
      ["أعمال السباكة"],
      ["خلاط حوض", "عدد", 1, 3000, 3000],
      ["خلاط بانيو", "عدد", 1, 5000, 5000],
      ["قاعدة معلقة", "عدد", 2, 9000, 18000],
      ["محبس زاوية", "عدد", 4, 300, 1200],
    ]);
    ws.getRow(4).hidden = true;
    ws.getRow(5).height = 1.5;
    ws.getRow(6).height = 60;
    const [sheet] = await readWorkbook((await wb.xlsx.writeBuffer()) as ArrayBuffer, "a.xlsx");
    const p = parseEstimate(sheet!.rows, findTable(sheet!.rows)!, UNITS, {}, sheet!.unseen);
    // they are read all the same: the sheet's total holds them
    expect(p.lines.map((l) => [l.description, !!l.hidden])).toEqual([
      ["خلاط حوض", false],
      ["خلاط بانيو", true],
      ["قاعدة معلقة", true],
      ["محبس زاوية", false],
    ]);
  });

  it("reads formulas by their result and a merged section name once", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("مقايسة");
    ws.addRow(["البند", "الوحدة", "الكمية", "الفئة", "الإجمالي"]);
    ws.addRow(["أعمال المباني"]);
    ws.mergeCells("A2:E2");
    ws.addRow(["مباني نصف طوبة", "م²", 21, 430.5, { formula: "C3*D3", result: 9040.5 }]);
    const [sheet] = await readWorkbook((await wb.xlsx.writeBuffer()) as ArrayBuffer, "a.xlsx");
    const p = parseEstimate(sheet!.rows, findTable(sheet!.rows)!, UNITS);
    expect(p.lines).toMatchObject([{ section: "أعمال المباني", qty: "21", rate: "430.5" }]);
  });
});
