/** An uploaded workbook may be anything: what it unpacks to and the ranges it names must not take the server down. */
import { randomBytes } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { assertUnpacks, loadCsv, loadXlsx } from "../xlsx-read";

/** A zip as small as one can be written by hand (no checksums: nobody here reads them). */
function zip(
  parts: Record<string, string | Buffer>,
  claim?: number,
  other: { local?: string; extra?: Buffer } = {},
): Buffer {
  const [files, index]: [Buffer[], Buffer[]] = [[], []];
  let at = 0;
  for (const [name, body] of Object.entries(parts)) {
    const data = deflateRawSync(body);
    const here = other.local ?? name;
    const extra = other.extra ?? Buffer.alloc(0);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    const size = claim ?? Buffer.byteLength(body);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(here.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(size, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt16LE(extra.length, 30);
    entry.writeUInt32LE(at, 42);
    files.push(local, Buffer.from(here), data);
    index.push(entry, Buffer.from(name), extra);
    at += 30 + here.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(parts).length, 8);
  end.writeUInt16LE(Object.keys(parts).length, 10);
  end.writeUInt32LE(Buffer.concat(index).length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...files, ...index, end]);
}
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const sheet = (after: string, cols = "") =>
  zip({
    "xl/workbook.xml": `<workbook ${NS} xmlns:r="${REL}"><sheets><sheet name="s" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="all">s!$A$1:$XFD$1048576</definedName></definedNames></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": `<worksheet ${NS}>${cols}<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>بند</t></is></c><c r="B1"><v>5</v></c></row></sheetData>${after}</worksheet>`,
  });

describe("loadXlsx", () => {
  it("reads an ordinary workbook; a merged name stays in its first cell", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("مقايسة");
    ws.addRow(["أعمال المباني"]);
    ws.mergeCells("A1:C1");
    ws.addRow(["مباني", 21]);
    const back = (await loadXlsx((await wb.xlsx.writeBuffer()) as ArrayBuffer)).worksheets[0]!;
    expect([back.getCell("A1").value, back.getCell("B1").value, back.getCell("B2").value]).toEqual([
      "أعمال المباني",
      null,
      21,
    ]);
  });

  it("ranges over the whole sheet are not written out cell by cell", async () => {
    const all = "A1:XFD1048576";
    const started = Date.now();
    const wb = await loadXlsx(
      sheet(
        `<mergeCells count="1"><mergeCell ref="${all}"/></mergeCells>` +
          `<dataValidations count="1"><dataValidation type="list" sqref="${all}"><formula1>"a"</formula1></dataValidation></dataValidations>`,
        '<cols><col min="1000000000" max="1000000001" width="9"/></cols>',
      ),
    );
    expect(wb.worksheets[0]!.getCell("B1").value).toBe(5);
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it("stops at what it really unpacks to, whatever the file says of itself", () => {
    // it claims a single byte
    const bomb = zip({ "xl/worksheets/sheet1.xml": Buffer.alloc(80 * 1024 * 1024) }, 1);
    expect(bomb.length).toBeLessThan(200 * 1024);
    expect(() => assertUnpacks(bomb)).toThrow();
    // many parts, each under the cap, count together
    const parts = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`xl/p${i}.xml`, Buffer.alloc(400)]));
    expect(() => assertUnpacks(zip(parts), 10_000, 1999)).toThrow();
    expect(() => assertUnpacks(zip(parts), 10_000, 2000)).not.toThrow();
  });

  it("measures every part the reader would open, whatever the index counts", () => {
    const parts = { "xl/a.xml": "a", "xl/worksheets/sheet1.xml": Buffer.alloc(5000), "xl/b.xml": "b" };
    const file = zip(parts);
    const end = file.length - 22;
    expect(() => assertUnpacks(file, 10_000, 6000)).not.toThrow();
    // it says it holds one part; the reader goes on as long as there are entries
    const fewer = Buffer.from(file);
    fewer.writeUInt16LE(1, end + 10);
    expect(() => assertUnpacks(fewer, 10_000, 1000)).toThrow();
    // an index said to begin or to end elsewhere, and the fields that point to another index
    for (const [at, value, bytes] of [
      [end + 16, file.readUInt32LE(end + 16) - 1, 4],
      [end + 12, file.readUInt32LE(end + 12) - 1, 4],
      [end + 8, 0xffff, 2],
      [end + 10, 0xffff, 2],
      [end + 12, 0xffffffff, 4],
      [end + 16, 0xffffffff, 4],
    ] as const) {
      const other = Buffer.from(file);
      other.writeUIntLE(value, at, bytes);
      expect(() => assertUnpacks(other)).toThrow();
    }
  });

  it("a picture may be large, a sheet called one may not", () => {
    const big = Buffer.alloc(5000);
    const check = (name: string, other?: { local?: string; extra?: Buffer }) => () =>
      assertUnpacks(zip({ [name]: big }, undefined, other), 10_000, 1000);
    expect(check("xl/media/image1.png")).not.toThrow();
    expect(check("xl/worksheets/sheet1.xml")).toThrow();
    // the reader takes ".." out of a name, and goes by the name beside the part or by a second one in the index
    expect(check("xl/media/../worksheets/sheet1.xml")).toThrow();
    expect(check("xl/media/image1.png", { local: "xl/worksheets/sheet1.xml" })).toThrow();
    const named = Buffer.concat([
      Buffer.from([0x75, 0x70, 29, 0, 1, 0, 0, 0, 0]),
      Buffer.from("xl/worksheets/sheet1.xml"),
    ]);
    expect(check("xl/media/image1.png", { extra: named })).toThrow();
  });

  it("one part named over and over is not unpacked over and over", () => {
    const file = zip({ "xl/a.xml": Buffer.alloc(2000, "ab"), "xl/b.xml": randomBytes(3000) });
    const end = file.length - 22;
    const start = file.readUInt32LE(end + 16);
    const index = file.subarray(start, end);
    const named = (times: number) => {
      const tail = Buffer.from(file.subarray(end));
      tail.writeUInt32LE(index.length * times, 12);
      return Buffer.concat([file.subarray(0, start), ...Array.from({ length: times }, () => index), tail]);
    };
    expect(() => assertUnpacks(named(1))).not.toThrow();
    expect(() => assertUnpacks(named(3))).toThrow();
    // nor are more parts than a workbook has, however small
    const many = (n: number) => zip(Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, ""])));
    expect(() => assertUnpacks(many(1000))).not.toThrow();
    expect(() => assertUnpacks(many(5001))).toThrow();
  });

  it("a small file that stands for a lot is refused: sheets by the hundred, one long text in every cell", async () => {
    const book = async (fill: (wb: ExcelJS.Workbook) => void) => {
      const wb = new ExcelJS.Workbook();
      fill(wb);
      return Buffer.from((await wb.xlsx.writeBuffer({ useSharedStrings: true })) as ArrayBuffer);
    };
    const sheets = (n: number) =>
      book((wb) => {
        for (let i = 0; i < n; i++) wb.addWorksheet(`s${i}`).getCell("A1").value = i;
      });
    expect((await loadXlsx(await sheets(100))).worksheets).toHaveLength(100);
    await expect(loadXlsx(await sheets(101))).rejects.toThrow();
    const long = "ب".repeat(1_000_000);
    const file = await book((wb) => {
      const ws = wb.addWorksheet("s");
      for (let i = 1; i <= 21; i++) ws.getCell(i, 1).value = long;
    });
    expect(file.length).toBeLessThan(100_000);
    await expect(loadXlsx(file)).rejects.toThrow();
  });

  it("refuses what is not a workbook", async () => {
    await expect(loadXlsx(Buffer.from("PK not a zip"))).rejects.toThrow();
  });
});

describe("loadCsv", () => {
  const code = (p: Promise<unknown>) => p.catch((e: { details?: { message: string }[] }) => e.details?.[0]?.message);
  it("reads a list, every cell as it is written: a code keeps its zeros, a date is not guessed", async () => {
    const file = Buffer.from("كود,تاريخ,سعر\n00123,03-04-2026,12.50\n");
    const row = (await loadCsv(file)).worksheets[0]!.getRow(2);
    expect([1, 2, 3].map((c) => row.getCell(c).value)).toEqual(["00123", "03-04-2026", "12.50"]);
  });
  it("stops at a file that is too large, or small and made of empty cells", async () => {
    expect(await code(loadCsv(Buffer.alloc(5 * 1024 * 1024 + 1, "a")))).toBe("IMPORT_CSV_TOO_LARGE");
    expect(await code(loadCsv(Buffer.alloc(400_000, ",")))).toBe("IMPORT_CSV_TOO_LARGE");
    for (const end of ["\n", "\r"]) expect(await code(loadCsv(Buffer.alloc(60_000, end)))).toBe("IMPORT_CSV_TOO_LARGE");
    // a line that ends the way Windows writes it is one line
    const windows = Buffer.from("a\r\n".repeat(30_000));
    expect((await loadCsv(windows)).worksheets[0]!.rowCount).toBe(30_000);
  });
});
