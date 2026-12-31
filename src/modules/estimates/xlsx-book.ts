/** The look of our estimate workbooks: the brand's colours, a title band with the mark, and rows ready to print. */
import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import type ExcelJS from "exceljs";
import { formatFor, FORMATS } from "@/lib/xlsx";

// the design tokens as Excel writes colours (design/DESIGN_SYSTEM.md)
export const PAINT = {
  ink: "FF0A0908",
  text: "FF161412",
  soft: "FF6E675E",
  rule: "FFE7E1D7",
  section: "FFF5EBD8",
  panel: "FFFBF9F5",
  cream: "FFF6E6CC",
  gold: "FFA88A5F",
  danger: "FFC0392B",
} as const;
const FONT = "Segoe UI";

export type Cell = string | number | null | { formula: string; result?: number };
export type Format = keyof typeof FORMATS | null;

export const num = (v: string | null | undefined) => (v === null || v === undefined || v === "" ? null : Number(v));
const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });

// A4 on its side, in points, inside the margins below
const PAPER = { width: (11.69 - 0.8) * 72, height: (8.27 - 1.05) * 72 };
/** A column on paper, in points: a little wider than on the screen. */
const widthOf = (chars: number) => chars * 5.6 + 2;

/** A right-to-left page printed as wide as its columns, on A4 with its page numbers. */
export function sheetOf(wb: ExcelJS.Workbook, name: string, widths: number[]) {
  const total = widths.reduce((a, w) => a + widthOf(w), 0);
  const ws = wb.addWorksheet(name, {
    views: [{ rightToLeft: true, showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      // a scale and not "fit to one page wide": with that Excel drops our page breaks
      scale: Math.min(100, Math.floor((97 * PAPER.width) / total)),
      horizontalCentered: true,
      margins: { left: 0.4, right: 0.4, top: 0.45, bottom: 0.6, header: 0.2, footer: 0.3 },
    },
    headerFooter: { oddFooter: `&C&"${FONT}"&8&P / &N` },
    properties: { tabColor: { argb: PAINT.gold } },
  });
  ws.columns = widths.map((width) => ({ width }));
  return ws;
}

export interface Look {
  bold?: boolean;
  size?: number;
  color?: string;
  fill?: string;
  /** A line under the row. */
  rule?: string;
  height?: number;
  /** Words that run on over the empty cells beside them. */
  runs?: boolean;
}
const NARROW = 16;
/** Excel fits a row to its words on the screen and cuts them in print, so each row is given the room it needs. */
const linesOf = (text: string, width: number, size: number) =>
  text.split("\n").reduce((n, part) => n + Math.max(1, Math.ceil((part.length * size) / (width * 10.5))), 0);

/** Text always as text: a name that starts with "=" never runs. */
export function put(ws: ExcelJS.Worksheet, cells: Cell[], formats: Format[] = [], look: Look = {}) {
  const row = ws.addRow([]);
  const size = look.size ?? 10;
  const wide = look.fill || look.rule ? ws.columns.length : 0;
  let lines = 1;
  // nothing past the last column: a coloured cell there would print pages of its own
  for (let i = 0; i < Math.min(ws.columns.length, Math.max(cells.length, wide)); i++) {
    const v = cells[i] ?? null;
    const cell = row.getCell(i + 1);
    const width = ws.columns[i]?.width ?? 10;
    const words = typeof v === "string";
    if (v !== null && v !== "") {
      cell.value = v as ExcelJS.CellValue;
      const f = words ? FORMATS.text : formats[i] && formatFor(formats[i]!, typeof v === "number" ? v : null);
      if (f) cell.numFmt = f;
      if (words && !look.runs) lines = Math.max(lines, linesOf(v, width, size));
    } else if (i >= wide) continue;
    cell.alignment = {
      vertical: "middle",
      wrapText: words && !look.runs,
      horizontal: words && width >= NARROW ? "right" : "center",
      // a number read from the right would show its minus behind it
      readingOrder: words ? "rtl" : "ltr",
    };
    cell.font = { name: FONT, size, bold: look.bold, color: { argb: look.color ?? PAINT.text } };
    if (look.fill) cell.fill = fill(look.fill);
    if (look.rule) cell.border = { bottom: { style: "thin", color: { argb: look.rule } } };
  }
  row.height = Math.max(look.height ?? 20, lines * size * 1.65 + 6);
  return row;
}

export const line = (ws: ExcelJS.Worksheet, cells: Cell[], formats?: Format[], look?: Look) =>
  put(ws, cells, formats, { rule: PAINT.rule, ...look });
/** Rows that are printed on one page with the row after them: a heading and its first line, a last line and its total. */
const withNext = new WeakMap<ExcelJS.Worksheet, Set<number>>();
export const keep = (ws: ExcelJS.Worksheet, row: number) =>
  withNext.set(ws, (withNext.get(ws) ?? new Set<number>()).add(row));
export const section = (ws: ExcelJS.Worksheet, cells: Cell[], formats?: Format[]) => {
  const row = put(ws, cells, formats, { bold: true, size: 12, fill: PAINT.section, height: 28, runs: true });
  keep(ws, row.number);
};
export const subtotal = (ws: ExcelJS.Worksheet, cells: Cell[], formats?: Format[]) => {
  const row = put(ws, cells, formats, { bold: true, fill: PAINT.panel, rule: PAINT.gold, height: 24, runs: true });
  keep(ws, row.number - 1);
};
export const grandTotal = (ws: ExcelJS.Worksheet, cells: Cell[], formats?: Format[]) => {
  const look = { bold: true, size: 14, color: PAINT.cream, fill: PAINT.ink, height: 36, runs: true };
  const row = put(ws, cells, formats, look);
  keep(ws, row.number - 1);
  return row;
};

/** Page breaks where a heading or a total would be left alone on a page. */
export function paginate(ws: ExcelJS.Worksheet) {
  const page = (PAPER.height * 100) / ws.pageSetup.scale!;
  const kept = withNext.get(ws) ?? new Set<number>();
  const height = (n: number) => ws.getRow(n).height ?? 15;
  const titles = Number(ws.pageSetup.printTitlesRow?.split(":")[0] ?? 0);
  const repeated = titles ? height(titles) : 0;
  let used = 0;
  for (let n = 1; n <= ws.rowCount;) {
    let end = n;
    let block = height(n);
    while (kept.has(end) && end < ws.rowCount) block += height(++end);
    if (used && used + block > page) {
      // as far as Excel's last column; by itself ExcelJS names one past it
      ws.getRow(n - 1).addPageBreak(undefined, 16384);
      used = repeated;
    }
    used += block;
    n = end + 1;
  }
}

/** The column titles of a page: they stay in view and head every printed page. */
export function head(ws: ExcelJS.Worksheet, titles: string[]) {
  const row = put(ws, titles, [], { bold: true, color: PAINT.cream, fill: PAINT.text, height: 26 });
  ws.views = [{ ...ws.views[0], state: "frozen", ySplit: row.number, xSplit: 0 } as ExcelJS.WorksheetView];
  ws.pageSetup.printTitlesRow = `${row.number}:${row.number}`;
}
/** The column titles of one table among several on a page. */
export const smallHead = (ws: ExcelJS.Worksheet, titles: string[]) =>
  keep(ws, put(ws, titles, [], { size: 9, color: PAINT.soft, fill: PAINT.panel, rule: PAINT.rule }).number);

let mark: Buffer | null = null;
/** The band at the top of a page: whose estimate it is, with the company's mark at the far end. */
export function title(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, name: string, facts: string[]) {
  const last = ws.columns.length;
  const band = (text: string, look: Look) => {
    const row = put(ws, [text], [], { fill: PAINT.ink, color: PAINT.cream, runs: true, ...look });
    ws.mergeCells(row.number, 1, row.number, Math.max(1, last - 1));
    row.getCell(1).alignment = { vertical: "middle", horizontal: "right", readingOrder: "rtl", indent: 1 };
  };
  band(name, { bold: true, size: 18, height: 40 });
  band(facts.join("   ·   "), { height: 24 });
  put(ws, [], [], { fill: PAINT.gold }).height = 3;
  mark ??= readFileSync(path.join(process.cwd(), "public", "brand", "trust-mark.png"));
  // ExcelJS types its own Buffer; the bytes are the same
  const id = wb.addImage({ buffer: mark as never, extension: "png" });
  const [w, h] = [37, 48];
  const lastPx = (ws.columns[last - 1]!.width ?? 10) * 7 + 5;
  ws.addImage(id, { tl: { col: last - Math.min(1, (w + 16) / lastPx), row: 0.2 }, ext: { width: w, height: h } });
}
