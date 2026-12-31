/**
 * An estimate somebody keeps in Excel → rows this system can price. Offices lay these sheets out by hand: title rows
 * on top, the section names between the lines, subtotals, notes beside the table. The table is found by its headings;
 * everything read is shown before anything is written.
 */
import { normalizeArabic } from "@/lib/arabic";
import { normalizeNumberInput } from "@/lib/digits";
import { D, lineTotal, perEnteredUnit, round2, round3, round4, sum, type DecimalLike } from "@/lib/money";
import { loadSheets } from "@/lib/xlsx-read";
import { textOf } from "@/modules/catalog/import/parse";

export const MAX_IMPORT_ROWS = 2000;
/** Tables stand side by side in a tab: a take-off of façades reaches column CR. */
const MAX_COLUMNS = 120;
export const IMPORT_FIELDS = ["item", "unit", "qty", "rate", "total", "note", "clientMaterials"] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];
export type Columns = Record<ImportField, number | null>;

export interface SheetRows {
  name: string;
  rows: string[][];
  /** Put away in Excel (often what is left of another project): never read. */
  hidden?: boolean;
  /** Rows (1-based) nobody sees in Excel or on its paper: hidden, or squeezed to a hair. Its totals still hold them. */
  unseen?: number[];
}

export interface ImportedLine {
  /** The row of the sheet (1-based), for messages. */
  row: number;
  section: string;
  description: string;
  unitText: string;
  /** Null when the word names no unit of the system. */
  unitCode: string | null;
  qty: string;
  rate: string | null;
  note: string | null;
  clientMaterials: string | null;
  /** The row's own total when quantity × rate does not come to it. */
  sheetTotal: string | null;
  /** Its row is not seen in Excel. */
  hidden?: true;
}

export interface Table {
  headerRow: number;
  headers: string[];
  columns: Columns;
}

/** A row lower than this, in points, shows none of its text. */
const READABLE = 5;

/** Every sheet as text. A merged cell holds its text in its first column (a section name merged over the row). */
export async function readWorkbook(buf: ArrayBuffer, filename: string): Promise<SheetRows[]> {
  return (await loadSheets(buf, filename)).worksheets.map((ws) => {
    const rows: string[][] = [];
    const unseen: number[] = [];
    const last = Math.min(ws.rowCount, MAX_IMPORT_ROWS + 1);
    for (let i = 1; i <= last; i++) {
      const cells: string[] = [];
      const row = ws.getRow(i);
      if (row.hidden || (row.height !== undefined && row.height < READABLE)) unseen.push(i);
      row.eachCell({ includeEmpty: false }, (cell, col) => {
        if (col > MAX_COLUMNS) return;
        cells[col - 1] = textOf(cell);
      });
      rows.push(Array.from({ length: cells.length }, (_, k) => cells[k] ?? ""));
    }
    return { name: ws.name, rows, hidden: ws.state !== "visible", unseen };
  });
}

const norm = (s: string) =>
  normalizeArabic(s)
    .replace(/ـ/g, "")
    .replace(/[_\-:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Words that name a column, the surest first; a column is used once. */
const HEADINGS: Record<ImportField, RegExp[]> = {
  item: [/^(ال)?(بند|بيان|وصف|توصيف|اسم البند|اعمال|item|description)( |$)/],
  unit: [/^(ال)?(وحده|unit)( |$)/],
  qty: [/^(ال)?(كميه|كميات|qty|quantity)( |$)/],
  rate: [/^(ال)?(فيه|سعر|rate|price|unit price)( |$)/],
  note: [/^(ال)?(ملاحظات|ملاحظه|notes?|remarks)( |$)/],
  clientMaterials: [/^(توريد|خامات) (علي )?(ال)?(مالك|عميل)( |$)/],
  total: [/^(ال)?(اجمالي|total|amount)( |$)/, /^(ال)?قيمه( |$)/],
};

export function findTable(rows: string[][]): Table | null {
  for (let i = 0; i < Math.min(rows.length, 60); i++) {
    const headers = rows[i]!;
    const columns = Object.fromEntries(IMPORT_FIELDS.map((f) => [f, null])) as Columns;
    const used = new Set<number>();
    for (const f of Object.keys(HEADINGS) as ImportField[]) {
      const at = HEADINGS[f]
        .map((re) => headers.findIndex((h, c) => !used.has(c) && re.test(norm(h))))
        .find((c) => c >= 0);
      if (at !== undefined) {
        columns[f] = at;
        used.add(at);
      }
    }
    if (columns.item !== null && columns.qty !== null && (columns.rate !== null || columns.total !== null))
      return { headerRow: i, headers, columns };
  }
  return null;
}

const UNIT_WORDS: Record<string, string[]> = {
  m2: ["م2", "متر مربع", "م.م", "م م", "مسطح", "متر2", "m2", "sqm"],
  m3: ["م3", "متر مكعب", "m3"],
  lm: ["م.ط", "م ط", "مط", "متر طولي", "طولي", "م.ط.", "lm", "ml", "m"],
  pcs: ["عدد", "بالعدد", "قطعه", "حبه", "ع", "pcs", "pc", "no", "nos"],
  lumpsum: ["مقطوعيه", "مقطوعه", "بالمقطوعيه", "مقطوع", "مقط", "ls", "l.s", "lump sum", "lumpsum"],
  kg: ["كجم", "كيلو", "كيلوجرام", "kg"],
  ton: ["طن", "ton"],
  bag: ["شيكاره", "شكاره", "bag"],
};

/** The unit an item's own words open with: "بالمتر المسطح — توريد وعمل …". */
const SAID: [string, RegExp][] = [
  ["m2", /^(ب?ال)?متر (ال)?(مسطح|مربع)/],
  ["lm", /^(ب?ال)?متر (ال)?طولي/],
  ["m3", /^(ب?ال)?متر (ال)?مكعب/],
  ["pcs", /^(ب?ال)?عدد /],
  ["lumpsum", /^(ب?ال)?مقطوعي/],
];
const MEASURED = ["m2", "lm", "m3"];
/**
 * The unit of a line. Its own words settle what the column leaves open: an empty or unclear cell ("م"), a "lump sum"
 * of 48.5, and square metres typed as cubic ones.
 */
export function lineUnit(
  cell: string,
  description: string,
  qty: DecimalLike,
  units: { code: string; nameAr: string }[],
): string | null {
  const typed = unitOf(cell, units);
  const said = SAID.find(([, re]) => re.test(norm(description)))?.[0];
  if (!said || said === typed || !units.some((u) => u.code === said)) return typed;
  const unclear = !typed && (!cell.trim() || norm(cell) === "م");
  const slip = MEASURED.includes(said) && ((typed === "lumpsum" && !D(qty).eq(1)) || typed === "m3");
  return unclear || slip ? said : typed;
}

export function unitOf(text: string, units: { code: string; nameAr: string }[]): string | null {
  const t = norm(text);
  if (!t) return null;
  const named = units.find((u) => norm(u.nameAr) === t || norm(u.code) === t);
  if (named) return named.code;
  const code = Object.keys(UNIT_WORDS).find((c) => UNIT_WORDS[c]!.includes(t));
  return code && units.some((u) => u.code === code) ? code : null;
}

/** A cell as a plain number, or null: "1,200.5", "٥٠", "1200 ج.م" → no; nor is a telephone number one. */
const numberOf = (cell: string | undefined): string | null => {
  const v = normalizeNumberInput(cell ?? "");
  return /^\d{1,10}(\.\d+)?$/.test(v) ? v : null;
};

/** Equal but for the rounding of a sheet (up to one pound). */
const near = (a: DecimalLike, b: DecimalLike) => D(a).minus(D(b)).abs().lte(1);

const SUMMARY = /^(ال)?(اجمالي|مجموع|صافي|نسبه الاشراف|اشراف|ضريبه|خصم|total|subtotal|supervision)/;
/** "أولاً", "ثانيا ً", "احدي عشر", "الرابع عشر": with tashkeel, a space before the tanween, and any hamza. */
const ORDINAL = new RegExp(
  "^\\s*(ال)?([أاإ]ول[ىي]?|ثان[ىي]|ثالث|رابع|خامس|سادس|سابع|ثامن|تاسع|عاشر|حاد[ىي]|[أاإ]حد[ىي]?|[أاإ]ثن[اىي]|عشرون)" +
    "[ةها]?\\s*ً?(\\s+(عشر[ةه]?|و\\s*(ال)?عشر[وي]ن))?\\s*ً?\\s*[:\\-–—]+[\\s:\\-–—]*",
);
/** "A : أعمال التأسيس", "ب- الدور الأول": a part of the section above it. */
const PART = /^\s*[A-Za-zأ-ي]\s*ً?\s*[:\-–—)]+\s*(?=\S{2})/;
/** "1 — أعمال المباني", "أولاً : كهرباء", "2- محارة" → the name alone. */
const sectionName = (s: string) =>
  s
    .replace(/^\s*[\d٠-٩]+(\s*[.\-–—:)]\s*)+/, "")
    .replace(ORDINAL, "")
    .replace(/\s+/g, " ")
    .trim();

export interface ParsedEstimate {
  lines: ImportedLine[];
  /**
   * Rows of the table that hold something but no line: subtotals, a line with no name, a value that isn't a number,
   * and a name with nothing but a total, read as a section name when the lines under it don't add up to that total.
   */
  skipped: { row: number; text: string; reason: "summary" | "noName" | "badNumber" | "totalOnly" }[];
  /** Unit words the system doesn't know, as written. */
  unknownUnits: string[];
}

export function parseEstimate(
  rows: string[][],
  table: Table,
  units: { code: string; nameAr: string }[],
  unitMap: Record<string, string> = {},
  unseen: readonly number[] = [],
): ParsedEstimate {
  const { columns: c, headerRow } = table;
  const out: ParsedEstimate = { lines: [], skipped: [], unknownUnits: [] };
  const at = (r: string[], f: ImportField) => (c[f] === null ? "" : (r[c[f]!] ?? "").trim());
  const known = new Set(Object.values(c).filter((x): x is number => x !== null));
  let section = "";
  let whole = "";
  // a section name with a total beside it, until its lines are known
  let heading: { row: number; text: string; total: string; from: number } | null = null;
  const closeHeading = () => {
    if (!heading) return;
    const lines = out.lines.slice(heading.from);
    const works = sum(lines.map((l) => lineTotal(l.qty, l.rate ?? "0")));
    const all = sum([works, ...lines.map((l) => l.clientMaterials ?? "0")]);
    if (!near(works, heading.total) && !near(all, heading.total))
      out.skipped.push({ row: heading.row, text: heading.text, reason: "totalOnly" });
    heading = null;
  };
  rows.slice(headerRow + 1).forEach((r, k) => {
    const row = headerRow + 2 + k;
    const name = at(r, "item");
    const [unitText, qtyText, rateText, totalText] = [at(r, "unit"), at(r, "qty"), at(r, "rate"), at(r, "total")];
    // what stands to the right of the table (remarks, side sums) is not part of it
    const first = r.slice(0, Math.max(...known) + 1).find((x) => x.trim() !== "") ?? "";
    if (!first) return;
    const label = name || first.trim();
    if (SUMMARY.test(norm(label)) && !unitText) {
      out.skipped.push({ row, text: label.slice(0, 120), reason: "summary" });
      return;
    }
    if (!unitText && !qtyText && !rateText) {
      closeHeading();
      if (PART.test(label)) {
        const part = sectionName(label.replace(PART, ""));
        // "أعمال تأسيس الكهرباء" says it all; "الدور الأول" needs the section it is a part of
        section = (/^[أا]عمال /.test(part) || !whole ? part : `${whole} · ${part}`).slice(0, 120);
      } else section = whole = sectionName(label).slice(0, 120);
      const sheetSum = numberOf(totalText);
      if (sheetSum && !D(sheetSum).isZero())
        heading = { row, text: `${label} · ${totalText}`.slice(0, 120), total: sheetSum, from: out.lines.length };
      return;
    }
    if (!name) {
      out.skipped.push({ row, text: r.filter(Boolean).join(" · ").slice(0, 120), reason: "noName" });
      return;
    }
    const qty = numberOf(qtyText);
    const total = numberOf(totalText);
    if ((qtyText && qty === null) || (rateText && numberOf(rateText) === null)) {
      out.skipped.push({ row, text: name.slice(0, 120), reason: "badNumber" });
      return;
    }
    const typed = numberOf(rateText);
    // no quantity: what the total says of it, or one when only the value is written (a lump sum)
    const amount = qty ?? (total ? (typed && !D(typed).isZero() ? perEnteredUnit(total, typed).toString() : "1") : "0");
    const rate = typed ?? (total && !D(amount).isZero() ? perEnteredUnit(total, amount).toString() : null);
    const unitCode = lineUnit(unitText, name, amount, units) ?? unitMap[unitText] ?? null;
    if (!unitCode && !out.unknownUnits.includes(unitText)) out.unknownUnits.push(unitText);
    const bought = numberOf(at(r, "clientMaterials"));
    // the row's total is the work alone, or with what the client bought for it
    const [lineQty, lineRate] = [round3(amount), rate === null ? null : round4(rate)];
    const worth = lineTotal(lineQty, lineRate ?? "0");
    out.lines.push({
      row,
      section,
      description: name
        .replace(/\s+/g, " ")
        .replace(/ (?=[.،؛])/g, "")
        .slice(0, 1000),
      unitText,
      unitCode,
      qty: lineQty.toString(),
      rate: lineRate === null ? null : lineRate.toString(),
      note: at(r, "note").slice(0, 300) || null,
      clientMaterials: bought && D(bought).gt(0) ? round2(bought).toString() : null,
      sheetTotal:
        total && !near(worth, total) && !near(sum([worth, bought ?? "0"]), total) ? round2(total).toString() : null,
      ...(unseen.includes(row) ? { hidden: true as const } : {}),
    });
  });
  closeHeading();
  out.skipped.sort((a, b) => a.row - b.row);
  return out;
}
