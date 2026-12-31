/**
 * Opens an .xlsx or a .csv somebody uploaded. An .xlsx is small on the wire but may be anything once unpacked, and
 * exceljs unpacks all of it and then writes out every cell a range names. So the real unpacked size is measured
 * first, and the parts that only carry ranges (merges, validations, column widths, defined names) are not read. What
 * is left can still be small and stand for a lot: many sheets, or one long text that every cell names. A .csv is what
 * it is, but each of its commas becomes a cell in memory.
 */
import "server-only";
import { Readable } from "node:stream";
import { inflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";
import { Validation } from "@/lib/errors";

/** Photos barely compress, so they fit; cells of the largest sheet we accept take a few megabytes. */
export const MAX_UNPACKED = 60 * 1024 * 1024;
const MAX_CELLS_XML = 30 * 1024 * 1024;
/** Files in the archive, and sheets of the workbook; the largest of the office's own has some thirty sheets. */
const MAX_PARTS = 5_000;
const MAX_SHEETS = 100;
/** Letters in all cells together, each counted as often as a cell shows it. */
const MAX_TEXT = 20_000_000;

const MAX_CSV = 5 * 1024 * 1024;
const MAX_CSV_CELLS = 300_000;
/** More than any list read here may have; the reader takes long over many lines. */
const MAX_CSV_LINES = 50_000;

const unreadable = () => new Error("XLSX_UNREADABLE");

/** A picture by the plain name of one. */
const PICTURE = /^xl\/media\/[^/]+$/;
/** The mark of a second name in the index, which the reader prefers. */
const OTHER_NAME = Buffer.from([0x75, 0x70]);

/**
 * Walks the archive's own index and unpacks each part with a cap; throws as soon as the budget is spent. The reader
 * goes on as long as it finds entries, so the index is walked to its end: the count beside it is not believed, nor is
 * an index that is said to be anywhere but right before the end (the wide fields of the 64-bit format included).
 */
export function assertUnpacks(buf: Buffer, max = MAX_UNPACKED, maxXml = MAX_CELLS_XML) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > buf.length) throw unreadable();
  if ([4, 6, 8, 10].some((i) => buf.readUInt16LE(end + i) === 0xffff)) throw unreadable();
  let at = buf.readUInt32LE(end + 16);
  if (at + buf.readUInt32LE(end + 12) !== end) throw unreadable();
  let [left, leftXml] = [max, maxXml];
  let [parts, packed] = [0, 0];
  while (at !== end) {
    if (at + 46 > end || buf.readUInt32LE(at) !== 0x02014b50 || ++parts > MAX_PARTS) throw unreadable();
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const extras = at + 46 + buf.readUInt16LE(at + 28);
    const extrasEnd = extras + buf.readUInt16LE(at + 30);
    const local = buf.readUInt32LE(at + 42);
    at = extrasEnd + buf.readUInt16LE(at + 32);
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw unreadable();
    // the name that counts is the one beside the part, not the one in the index
    const nameEnd = local + 30 + buf.readUInt16LE(local + 26);
    const from = nameEnd + buf.readUInt16LE(local + 28);
    if (from + size > buf.length || (method !== 0 && method !== 8)) throw unreadable();
    // every part has its own place in the file: one that is named again and again is unpacked as often
    if ((packed += size) > buf.length) throw unreadable();
    const xml =
      !PICTURE.test(buf.toString("utf8", local + 30, nameEnd)) || buf.subarray(extras, extrasEnd).includes(OTHER_NAME);
    const budget = xml ? Math.min(left, leftXml) : left;
    // zlib stops at the cap: a part that would unpack to gigabytes costs no more than the budget
    const real =
      method === 0 ? size : inflateRawSync(buf.subarray(from, from + size), { maxOutputLength: budget + 1 }).length;
    if (real > budget) throw unreadable();
    left -= real;
    if (xml) leftXml -= real;
  }
}

/** A merged cell keeps its text in its first cell, so merges are not needed to read a sheet. */
const RANGES = ["mergeCells", "dataValidations", "conditionalFormatting", "cols", "tableParts", "drawing", "extLst"];

/** Letters in a cell, and one for each piece they come in. */
function lengthOf(v: unknown): number {
  if (typeof v === "string") return v.length;
  if (!v || typeof v !== "object") return 0;
  if ("richText" in v) return (v.richText as { text: string }[]).reduce((n, r) => n + r.text.length + 1, 0);
  if ("result" in v) return lengthOf(v.result);
  return "text" in v ? lengthOf(v.text) : 0;
}

function assertReadable(wb: ExcelJS.Workbook) {
  if (wb.worksheets.length > MAX_SHEETS) throw unreadable();
  let text = 0;
  for (const ws of wb.worksheets)
    ws.eachRow((row) =>
      row.eachCell((cell) => {
        if ((text += lengthOf(cell.value)) > MAX_TEXT) throw unreadable();
      }),
    );
}

export async function loadXlsx(file: ArrayBuffer | Buffer): Promise<ExcelJS.Workbook> {
  const buf = Buffer.isBuffer(file) ? file : Buffer.from(file);
  assertUnpacks(buf);
  const wb = new ExcelJS.Workbook();
  // a name over a whole sheet would be written out cell by cell: names are not used here
  Object.defineProperty(wb.definedNames, "model", { get: () => [], set: () => undefined });
  await wb.xlsx.load(buf as unknown as ArrayBuffer, { ignoreNodes: RANGES });
  assertReadable(wb);
  return wb;
}

/**
 * Every cell as it is written. Left to itself, exceljs makes 123 of "00123" and the 4th of March of "03-04-2026", and
 * tries each word as a date, which takes longer than reading the file.
 */
export async function loadCsv(file: ArrayBuffer | Buffer): Promise<ExcelJS.Workbook> {
  const buf = Buffer.isBuffer(file) ? file : Buffer.from(file);
  let [commas, lines] = [0, 0];
  if (buf.length <= MAX_CSV)
    for (let i = 0; i < buf.length; i++) {
      if (buf[i] === 0x2c) commas++;
      // however a line ends: \n, \r\n or a \r alone
      else if (buf[i] === 0x0a || (buf[i] === 0x0d && buf[i + 1] !== 0x0a)) lines++;
    }
  if (buf.length > MAX_CSV || lines > MAX_CSV_LINES || commas + lines > MAX_CSV_CELLS)
    throw Validation("ملف CSV أكبر من المسموح", [{ message: "IMPORT_CSV_TOO_LARGE" }]);
  const wb = new ExcelJS.Workbook();
  await wb.csv.read(Readable.from(buf), { map: (v: unknown) => v } as never);
  return wb;
}

/** Whatever was uploaded, by its name. */
export const loadSheets = (file: ArrayBuffer | Buffer, filename: string) =>
  filename.toLowerCase().endsWith(".csv") ? loadCsv(file) : loadXlsx(file);
