/**
 * One way to write a list as an Excel file: a right-to-left sheet, Arabic headers, real numbers and dates (so Excel
 * can sum and sort them), a totals row where it means something, and a visible note when the rows were capped.
 * Text is always a text cell, so a name that starts with "=" is never run as a formula.
 */
import "server-only";
import ExcelJS from "exceljs";
import { formatInTimeZone } from "date-fns-tz";
import { round2, sum } from "@/lib/money";
import { BUSINESS_TZ } from "@/lib/time";

/** Rows in one file; more than this is said in the file, not silently dropped. */
export const EXPORT_CAP = 5000;

export type ColumnType = "text" | "money" | "price" | "qty" | "int" | "date" | "datetime";

export interface Column {
  header: string;
  type?: ColumnType;
  width?: number;
  /** Money columns only: add up in the last row. */
  total?: boolean;
}

export interface Sheet {
  name: string;
  columns: Column[];
  /** Money and quantities as the decimal strings the repos return; dates as YYYY-MM-DD or ISO instants. */
  rows: (string | number | null | undefined)[][];
  /** Text for the totals row, and notes written under the table. */
  totalLabel?: string;
  notes?: string[];
}

export const FORMATS: Partial<Record<ColumnType, string>> = {
  money: "#,##0.00",
  price: "#,##0.00##",
  qty: "#,##0.###",
  int: "0",
  date: "yyyy-mm-dd",
  datetime: "yyyy-mm-dd hh:mm",
  text: "@",
};

/** "#,##0.###" leaves a bare point after a whole number ("12."). `value` null = a formula, which may come to anything. */
export const formatFor = (type: ColumnType, value: number | null) =>
  type !== "qty" ? FORMATS[type]! : value === null ? "#,##0.00#" : Number.isInteger(value) ? "#,##0" : FORMATS.qty!;

/** Excel has no time zones: the cell holds what the clock in Cairo showed. */
function cellValue(v: string | number, type: ColumnType): string | number | Date {
  if (type === "text") return String(v);
  if (type === "date") return new Date(`${String(v).slice(0, 10)}T00:00:00Z`);
  if (type === "datetime") return new Date(`${formatInTimeZone(v as string, BUSINESS_TZ, "yyyy-MM-dd'T'HH:mm:ss")}Z`);
  return Number(v);
}

export async function toXlsx(sheet: Sheet): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "TRUST";
  const ws = wb.addWorksheet(sheet.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31), {
    views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }],
  });
  ws.columns = sheet.columns.map((c) => ({ header: c.header, width: c.width ?? (c.type ? 16 : 24) }));
  ws.getRow(1).font = { bold: true };
  const write = (values: (string | number | null | undefined)[]) => {
    const row = ws.addRow([]);
    values.forEach((v, i) => {
      if (v === null || v === undefined || v === "") return;
      const type = sheet.columns[i]?.type ?? "text";
      const cell = row.getCell(i + 1);
      cell.value = cellValue(v, type);
      cell.numFmt = formatFor(type, Number(v));
    });
    return row;
  };
  sheet.rows.forEach(write);
  if (sheet.rows.length && sheet.columns.some((c) => c.total)) {
    const totals = sheet.columns.map((c, i) =>
      c.total
        ? round2(
            sum(sheet.rows.map((r) => r[i]).filter((v) => v !== null && v !== undefined && v !== "") as string[]),
          ).toFixed(2)
        : i === 0
          ? null
          : undefined,
    );
    const row = write(totals);
    row.getCell(1).value = sheet.totalLabel ?? "";
    row.font = { bold: true };
  }
  for (const note of sheet.notes ?? []) {
    ws.addRow([]);
    ws.addRow([note]).font = { italic: true };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
