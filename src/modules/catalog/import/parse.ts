/**
 * XLSX/CSV import, parse step (pure apart from reading the workbook). Cells become strings first — numbers via
 * money.fromSpreadsheetNumber — then each row is validated with the same zod helpers the forms use.
 */
import ExcelJS from "exceljs";
import { normalizeArabic } from "@/lib/arabic";
import { normalizeNumberInput } from "@/lib/digits";
import { fromSpreadsheetNumber, fromSpreadsheetPercent, zBomQty, zPct, zRate } from "@/lib/money";
import { asDbDate, dateOnly } from "@/lib/time";
import { loadSheets } from "@/lib/xlsx-read";

export const IMPORT_KINDS = ["materials", "items", "bom"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

export interface FieldDef {
  key: string;
  required: boolean;
  /** Header synonyms (normalised) used by autoMap. */
  aliases: string[];
}

export const FIELDS: Record<ImportKind, FieldDef[]> = {
  materials: [
    { key: "code", required: false, aliases: ["code", "كود", "الكود"] },
    { key: "nameAr", required: true, aliases: ["name", "namear", "الاسم", "اسم الخامه", "الخامه", "خامه"] },
    { key: "nameEn", required: false, aliases: ["nameen", "english", "الاسم انجليزي"] },
    { key: "unit", required: true, aliases: ["unit", "الوحده", "وحده"] },
    { key: "wastePct", required: false, aliases: ["waste", "الهالك", "هالك", "نسبه الهالك"] },
    { key: "price", required: false, aliases: ["price", "السعر", "سعر"] },
    { key: "region", required: false, aliases: ["region", "المنطقه", "منطقه"] },
    { key: "supplier", required: false, aliases: ["supplier", "المورد", "مورد", "الشركه"] },
    { key: "effectiveFrom", required: false, aliases: ["date", "effectivefrom", "التاريخ", "تاريخ", "ساري من"] },
  ],
  items: [
    { key: "code", required: false, aliases: ["code", "كود", "الكود"] },
    {
      key: "nameAr",
      required: true,
      aliases: ["name", "namear", "البند", "اسم البند", "الاسم", "بيان الاعمال", "البيان"],
    },
    { key: "nameEn", required: false, aliases: ["nameen", "english"] },
    { key: "category", required: true, aliases: ["category", "القسم", "قسم", "الباب"] },
    { key: "unit", required: true, aliases: ["unit", "الوحده", "وحده"] },
    { key: "mode", required: false, aliases: ["mode", "pricing", "طريقه التسعير"] },
    { key: "fixedPrice", required: false, aliases: ["fixedprice", "fixed", "سعر مقطوع", "السعر المقطوع"] },
    { key: "laborRate", required: false, aliases: ["labor", "labour", "المصنعيه", "مصنعيه", "سعر المصنعيه"] },
    { key: "region", required: false, aliases: ["region", "المنطقه", "منطقه"] },
    { key: "supplier", required: false, aliases: ["supplier", "المورد", "مورد", "الشركه"] },
  ],
  bom: [
    { key: "item", required: true, aliases: ["item", "البند", "كود البند", "اسم البند"] },
    { key: "material", required: true, aliases: ["material", "الخامه", "خامه", "كود الخامه"] },
    { key: "qtyPerUnit", required: true, aliases: ["qty", "quantity", "الكميه", "كميه", "الكميه للوحده"] },
    { key: "wastePct", required: false, aliases: ["waste", "الهالك", "هالك"] },
    { key: "optional", required: false, aliases: ["optional", "اختياري"] },
  ],
};

export type Mapping = Record<string, number | null>;

export interface Sheet {
  headers: string[];
  rows: string[][];
}

export const MAX_ROWS = 5000;

export function cellText(v: ExcelJS.CellValue, numFmt?: string): string {
  if (v === null || v === undefined) return "";
  // "5%" is stored as 0.05: a percent-formatted number becomes "5", not "0.05"
  if (typeof v === "number") return numFmt?.includes("%") ? fromSpreadsheetPercent(v) : fromSpreadsheetNumber(v);
  if (typeof v === "string") return v.trim();
  if (typeof v === "boolean") return v ? "1" : "0";
  if (v instanceof Date) return dateOnly(v);
  if (typeof v === "object") {
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue, numFmt);
    // exceljs leaves out a result of 0 (and an empty one): see textOf
    if ("formula" in v || "sharedFormula" in v) return "";
    if ("richText" in v)
      return v.richText
        .map((r) => r.text)
        .join("")
        .trim();
    if ("text" in v) return String(v.text).trim();
    if ("error" in v) return "";
  }
  return String(v).trim();
}

/** The text of a cell; of one with a formula, its result, 0 included. */
export const textOf = (cell: ExcelJS.Cell) =>
  cellText(cell.type === ExcelJS.ValueType.Formula ? (cell.result as ExcelJS.CellValue) : cell.value, cell.numFmt);

/** First worksheet → header row + string cells. Throws on more than MAX_ROWS data rows. */
export async function readSheet(buf: ArrayBuffer, filename = "file.xlsx"): Promise<Sheet> {
  const ws = (await loadSheets(buf, filename)).worksheets[0];
  if (!ws) return { headers: [], rows: [] };
  if (ws.rowCount > MAX_ROWS + 1 || ws.columnCount > 200) throw new Error("TOO_MANY_ROWS");
  const all: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const cells: string[] = [];
    row.eachCell({ includeEmpty: false }, (cell, col) => {
      cells[col - 1] = textOf(cell);
    });
    all.push(Array.from({ length: cells.length }, (_, i) => cells[i] ?? ""));
  });
  const [headers = [], ...rows] = all;
  if (rows.length > MAX_ROWS) throw new Error("TOO_MANY_ROWS");
  const width = Math.max(headers.length, ...rows.map((r) => r.length));
  return {
    headers: Array.from({ length: width }, (_, i) => headers[i] ?? ""),
    rows: rows.filter((r) => r.some((c) => c !== "")),
  };
}

export function autoMap(kind: ImportKind, headers: string[]): Mapping {
  const norm = headers.map((h) => normalizeArabic(h).replace(/[_\-]/g, " "));
  const out: Mapping = {};
  for (const f of FIELDS[kind]) {
    const idx = norm.findIndex((h) => h === normalizeArabic(f.key) || f.aliases.some((a) => h === normalizeArabic(a)));
    out[f.key] = idx >= 0 ? idx : null;
  }
  return out;
}

export interface RowError {
  row: number; // 1-based spreadsheet row (header = 1)
  column: string;
  code: string;
}

export interface ParsedRow {
  row: number;
  v: Record<string, string | null>;
}

/** The words the pricing-mode cell accepts: the app's own labels in both languages and the export's words. */
const MODE_WORDS = {
  FIXED: ["سعر مقطوع", "مقطوع", "مقطوعيه", "fixed price", "fixed"],
  BOM_PLUS_LABOR: ["خامات + مصنعيه", "خامات ومصنعيه", "materials + labour", "materials + labor", "bom"],
};
const squeezed = (s: string) => s.replace(/\s*\+\s*/g, "+");

const numberFields: Record<string, { schema: { safeParse(v: string): { success: boolean; data?: string } } }> = {
  wastePct: { schema: zPct },
  price: { schema: zRate },
  fixedPrice: { schema: zRate },
  laborRate: { schema: zRate },
  qtyPerUnit: { schema: zBomQty },
};

/** Applies the mapping, checks required cells, numbers (Arabic digits accepted) and dates. */
export function mapRows(kind: ImportKind, sheet: Sheet, mapping: Mapping): { rows: ParsedRow[]; errors: RowError[] } {
  const errors: RowError[] = [];
  const rows: ParsedRow[] = [];
  for (const f of FIELDS[kind])
    if (f.required && (mapping[f.key] === null || mapping[f.key] === undefined))
      errors.push({ row: 1, column: f.key, code: "IMPORT_COLUMN_MISSING" });
  if (errors.length) return { rows, errors };

  sheet.rows.forEach((cells, i) => {
    const rowNo = i + 2;
    const out: ParsedRow = { row: rowNo, v: {} };
    let bad = false;
    for (const f of FIELDS[kind]) {
      const idx = mapping[f.key];
      const raw = idx === null || idx === undefined ? "" : (cells[idx] ?? "").trim();
      if (raw === "") {
        if (f.required) {
          errors.push({ row: rowNo, column: f.key, code: "IMPORT_REQUIRED" });
          bad = true;
        }
        out.v[f.key] = null;
        continue;
      }
      const num = numberFields[f.key];
      if (num) {
        const r = num.schema.safeParse(normalizeNumberInput(raw).replace(/%$/, ""));
        if (!r.success) {
          errors.push({ row: rowNo, column: f.key, code: "IMPORT_BAD_NUMBER" });
          bad = true;
          continue;
        }
        out.v[f.key] = r.data!;
        continue;
      }
      if (f.key === "effectiveFrom") {
        const d = normalizeNumberInput(raw).replace(/\//g, "-");
        // a real calendar date: "2026-02-30" must not roll over to March
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)) || dateOnly(asDbDate(d)) !== d) {
          errors.push({ row: rowNo, column: f.key, code: "IMPORT_BAD_DATE" });
          bad = true;
          continue;
        }
        out.v[f.key] = d;
        continue;
      }
      if (f.key === "mode") {
        const m = squeezed(normalizeArabic(raw));
        const mode = (["FIXED", "BOM_PLUS_LABOR"] as const).find((k) => MODE_WORDS[k].some((w) => squeezed(w) === m));
        if (!mode) {
          errors.push({ row: rowNo, column: f.key, code: "IMPORT_BAD_VALUE" });
          bad = true;
          continue;
        }
        out.v[f.key] = mode;
        continue;
      }
      if (f.key === "optional") {
        const o = normalizeArabic(normalizeNumberInput(raw));
        const yes = ["نعم", "ايوه", "اختياري", "yes", "true", "1"].includes(o);
        if (!yes && !["لا", "no", "false", "0"].includes(o)) {
          errors.push({ row: rowNo, column: f.key, code: "IMPORT_BAD_VALUE" });
          bad = true;
          continue;
        }
        out.v[f.key] = yes ? "1" : "0";
        continue;
      }
      out.v[f.key] = raw;
    }
    if (!bad) rows.push(out);
  });
  return { rows, errors };
}
