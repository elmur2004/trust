/**
 * كشوف الحصر against Postgres: lines measured from a sheet, rooms with their own openings, starting an estimate for
 * another apartment, and reading the office's workbook through the route (docs/modules/03-estimates-boq.md → Acceptance,
 * "Measure sheets").
 */
import ExcelJS from "exceljs";
import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST as importRoute } from "@/app/api/estimates/import/route";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { decide } from "@/modules/approvals/service";
import { buildBrickCatalog } from "@/test/fixtures/catalog";
import { buildUser } from "@/test/fixtures/users";
import { buildEstimatePdfData } from "../pdf-data";
import { takeoffInput } from "../schema";
import * as svc from "../service";
import { saveTakeoff } from "../takeoff-service";
import { getTakeoff } from "../work-repo";
import { estimateWorkbook } from "../xlsx";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("@/lib/auth/session", () => ({ requireCtx: async () => who.ctx }));

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    const { body } = toProblem(e);
    return (body.details as { message: string }[] | undefined)?.[0]?.message ?? body.code;
  }
};
/** What a raw statement outside the services is told by the database. */
const refusedByDb = (p: Promise<unknown>) =>
  p.then(
    () => "OK",
    (e: Error) =>
      /immutable|check constraint|foreign key constraint|unique constraint/i.exec(e.message)?.[0] ?? e.message,
  );

describe("measure sheets (real Postgres)", () => {
  let manager: Ctx;
  let accountant: Ctx;
  let engineer: Ctx;
  let cat: Awaited<ReturnType<typeof buildBrickCatalog>>;
  let boss: PgBoss;
  let n = 0;

  const newClient = () =>
    db.client.create({
      data: {
        code: `CL-S-${++n}-${Date.now()}`,
        name: "عميل تجريبي",
        phone: `0108000${1000 + n}`,
        address: "التجمع",
      },
    });
  const fixedItem = (nameAr: string, unitCode: "m2" | "pcs", price: string) =>
    db.catalogItem.create({
      data: {
        nameAr: `${nameAr} ${cat.tag}`,
        categoryId: cat.category.id,
        unitId: cat.units[unitCode]!,
        searchKey: nameAr,
        pricingMode: "FIXED",
        fixedUnitPrice: price,
      },
    });
  const revision = async (id: string) => (await db.estimateVersion.findUniqueOrThrow({ where: { id } })).editRevision;
  const line = (id: string) => db.estimateLine.findUniqueOrThrow({ where: { id }, include: { components: true } });
  const linesOf = (versionId: string) =>
    db.estimateLine.findMany({
      where: { versionId },
      orderBy: { sortOrder: "asc" },
      include: { components: true, measureSheet: true },
    });

  async function draft() {
    const e = await svc.createEstimate(manager, {
      from: { kind: "blank" },
      title: "شقة بكشوف",
      regionId: cat.region.id,
      clientId: (await newClient()).id,
      areaM2: "120",
    });
    const { sectionId } = await svc.addSection(manager, { versionId: e.versionId, titleAr: "مباني" });
    const add = async (catalogItemId: string, qty = "10") =>
      (
        await svc.addLine(manager, {
          versionId: e.versionId,
          sectionId,
          catalogItemId,
          qty,
          clientSuppliedMaterials: false,
        })
      ).lineId;
    return { ...e, sectionId, add, lineId: await add(cat.item.id) };
  }
  const row = (length: string, width: string, over: object = {}) => ({ length, width, ...over });
  const walls = (over: object = {}) => ({
    key: "walls",
    nameAr: "مباني نص طوبة",
    unitCode: "m2",
    rows: [row("3.5", "2.8", { place: "الريسبشن" }), row("0.9", "2.2", { label: "خصم باب", deduct: true })],
    ...over,
  });
  const save = async (versionId: string, input: object, ctx = manager) =>
    saveTakeoff(
      ctx,
      takeoffInput.parse({ versionId, expectedRevision: await revision(versionId), rooms: [], ...input }),
    );
  const send = async (versionId: string) => {
    await svc.submitForReview(manager, versionId);
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: versionId, status: "PENDING" } });
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
    await svc.sendVersion(manager, versionId);
  };

  beforeAll(async () => {
    boss = new PgBoss({ connectionString: process.env.DATABASE_URL!, schema: "pgboss", schedule: false });
    boss.on("error", () => undefined);
    await boss.start();
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    accountant = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    engineer = { userId: (await buildUser(db, { role: "SITE_ENGINEER" })).id, role: "SITE_ENGINEER", projectIds: [] };
    cat = await buildBrickCatalog(db);
  });
  afterAll(async () => {
    const g = globalThis as unknown as { trustBoss?: Promise<PgBoss> };
    await (await g.trustBoss)?.stop({ graceful: false });
    await boss.stop({ graceful: false });
  });

  it("a line takes the total of its sheet and its materials follow; the sheet keeps its id when it is saved again", async () => {
    const d = await draft();
    const r = await save(d.versionId, {
      sheets: [walls()],
      rules: [{ lineId: d.lineId, measure: "SHEET", sheet: "walls", factor: "1.05" }],
    });
    expect(r).toEqual({ changed: 1, zero: 0 });
    // 3.5 × 2.8 − 0.9 × 2.2 = 7.82, then 5 % waste
    const l = await line(d.lineId);
    expect(l.qty.toString()).toBe("8.211");
    // bricks: 55 per m² + 5 % waste
    expect(l.components.find((c) => c.materialId === cat.materials.brick.id)!.totalQty.toString()).toBe("474.185");

    const dto = await getTakeoff(manager, d.versionId);
    const id = dto.sheets[0]!.id;
    expect(dto.sheets).toMatchObject([
      { nameAr: "مباني نص طوبة", unitCode: "m2", rows: [{ place: "الريسبشن", length: "3.5" }, { deduct: true }] },
    ]);
    expect(dto.sections[0]!.lines[0]).toMatchObject({ measure: "SHEET", sheet: id, factor: "1.05" });
    expect(dto.units.slice(0, 1)).toMatchObject([{ code: expect.stringMatching(/^(m2|m3|lm)$/) }]);

    await save(d.versionId, { sheets: [walls({ key: id, id, rows: [row("4", "2.8")] })] });
    expect((await line(d.lineId)).measureSheetId).toBe(id);
    expect((await line(d.lineId)).qty.toString()).toBe("11.76");
    // a page that doesn't send its sheets leaves them alone
    await save(d.versionId, { waterproofUpstand: "0.4" });
    expect((await getTakeoff(manager, d.versionId)).sheets).toHaveLength(1);
    expect((await line(d.lineId)).qty.toString()).toBe("11.76");
  });

  it("the office's workbook holds the sheets, and a line's quantity there is their live total; the client's has neither", async () => {
    const d = await draft();
    const door = { kind: "DOOR", count: 2, width: "0.8", height: "2.2" };
    const bath = { nameAr: "حمام", kind: "BATHROOM", level: "الدور الأول", length: "2", width: "1.5", height: "2.8" };
    const rooms = [{ ...bath, doorCount: "0", openings: [door] }];
    const rules = [{ lineId: d.lineId, measure: "SHEET", sheet: "walls", factor: "1.05", extra: "-0.5" }];
    await save(d.versionId, { rooms, sheets: [walls()], rules });
    const open = async (layout: "client" | "internal") => {
      const wb = new ExcelJS.Workbook();
      const f = await estimateWorkbook(manager, d.versionId, layout);
      await wb.xlsx.load(new Uint8Array(f.buf).buffer as ArrayBuffer);
      const words = JSON.stringify(wb.worksheets.map((w) => w.getSheetValues()));
      const rowOf = (page: string, text: string) => {
        const found: ExcelJS.Row[] = [];
        wb.getWorksheet(page)!.eachRow((r) => {
          if (JSON.stringify(r.values).includes(text)) found.push(r);
        });
        return found;
      };
      return { pages: wb.worksheets.map((w) => w.name), words, rowOf };
    };

    const office = await open("internal");
    expect(office.pages).toEqual(["المقايسة", "الحصر", "كشوف الحصر"]);
    const [added, taken, total] = ["الريسبشن", "خصم باب", "إجمالي"].map((x) => office.rowOf("كشوف الحصر", x).at(-1)!);
    expect(added!.getCell("G").value).toEqual({ formula: `D${added!.number}*E${added!.number}`, result: 9.8 });
    expect(taken!.getCell("G").value).toEqual({ formula: `-D${taken!.number}*E${taken!.number}`, result: -1.98 });
    expect(total!.getCell("G").value).toMatchObject({ result: 7.82 });
    const [item] = office.rowOf("المقايسة", cat.item.nameAr);
    expect(item!.getCell("D").value).toEqual({
      formula: `ROUND(MAX(0,'كشوف الحصر'!G${total!.number}*1.05-0.5),3)`,
      result: 7.711,
    });
    expect(office.words).toContain("كشف حصر: مباني نص طوبة × 1.05 − 0.5");
    expect(office.rowOf("الحصر", "باب 0.8×2.2 (العدد 2)")).toHaveLength(1);
    expect(office.rowOf("الحصر", "الدور الأول")).toHaveLength(1);

    const client = await open("client");
    expect(client.pages).toEqual(["المقايسة", "الحصر"]);
    expect(client.rowOf("المقايسة", cat.item.nameAr)[0]!.getCell("D").value).toBe(7.711);
    for (const own of ["كشف حصر", "مباني نص طوبة", "خصم باب"]) expect(client.words).not.toContain(own);
  });

  it("a typical floor counts as many times as it is built, in every version and in the client's plan", async () => {
    const d = await draft();
    const bed = { nameAr: "غرفة نوم", kind: "BEDROOM", length: "4", width: "3", height: "3", doorCount: 0 };
    const typical = { ...bed, level: "الدور المتكرر", floors: 4 };
    const rooms = [{ ...bed, level: "الدور الأرضي" }, typical, { ...typical, nameAr: "غرفة الأولاد", count: 2 }];
    await save(d.versionId, { rooms, rules: [{ lineId: d.lineId, measure: "FLOOR_AREA" }] });
    expect((await line(d.lineId)).qty.toString()).toBe("156"); // 12 + 4 × (12 + 2 × 12)
    const { plan } = await buildEstimatePdfData(db, d.versionId, "client-summary");
    expect(plan.map((p) => [p.name, p.times, p.total, p.rooms.length])).toEqual([
      ["الدور الأرضي", 1, "12", 1],
      ["الدور المتكرر", 4, "36", 3],
    ]);
    const wb = new ExcelJS.Workbook();
    const f = await estimateWorkbook(manager, d.versionId, "client");
    await wb.xlsx.load(new Uint8Array(f.buf).buffer as ArrayBuffer);
    const page: unknown[] = [];
    wb.getWorksheet("الحصر")!.eachRow((r) => page.push([r.getCell(1).value, r.getCell(3).value, r.getCell(8).value]));
    expect(page).toContainEqual(["غرفة نوم", 4, 48]);
    expect(page).toContainEqual(["غرفة الأولاد", 8, 96]);
    expect(JSON.stringify(page)).toContain("الدور المتكرر (متكرر × 4: العدد والمسطحات للأدوار كلها)");
    await send(d.versionId);
    const next = await svc.createNextVersion(manager, d.estimateId);
    expect((await getTakeoff(manager, next.versionId)).rooms.map((r) => r.floors)).toEqual([1, 4, 4]);
    for (const floors of [0, 100]) {
      expect(() => takeoffInput.parse({ versionId: "v", expectedRevision: 1, rooms: [{ ...bed, floors }] })).toThrow();
      const write = db.$executeRaw`UPDATE "EstimateRoom" SET "floors" = ${floors} WHERE "versionId" = ${next.versionId}`;
      expect(await refusedByDb(write)).toMatch(/check constraint/i);
    }
  });

  it("each room takes away its own openings, and a line may ask for one room by name", async () => {
    const d = await draft();
    const bath = { kind: "BATHROOM", length: "2", width: "1.8", height: "2.8", doorCount: 0 };
    await save(d.versionId, {
      rooms: [
        {
          ...bath,
          nameAr: "حمام الماستر",
          level: "الدور الأول",
          waterproofHeight: "0.15",
          openings: [
            { kind: "DOOR", count: 1, width: "0.8", height: "2.2" },
            { kind: "OPENING", count: 2, width: "0.5", height: "0.5" },
          ],
        },
        { ...bath, nameAr: "حمام الضيوف" },
      ],
      rules: [{ lineId: d.lineId, measure: "WALL_AREA", names: ["حمام غرفة الماستر"] }],
    });
    // 7.6 × 2.8 − 0.8 × 2.2 − 2 × 0.5 × 0.5
    expect((await line(d.lineId)).qty.toString()).toBe("19.02");
    const { rooms } = await getTakeoff(manager, d.versionId);
    expect(rooms).toMatchObject([
      { level: "الدور الأول", waterproofHeight: "0.15", openings: [{ kind: "DOOR" }, { kind: "OPENING", count: 2 }] },
      { level: null, openings: [] },
    ]);
    // the insulation of the one room climbs less than the rest
    await save(d.versionId, {
      rooms: rooms.map((r) => ({ ...r, id: undefined })),
      rules: [{ lineId: d.lineId, measure: "WATERPROOFING", rooms: ["BATHROOM"] }],
    });
    // 3.6 + 7.6 × 0.15, and 3.6 + 7.6 × 0.3
    expect((await line(d.lineId)).qty.toString()).toBe("10.62");
  });

  it("a sheet of another estimate is refused, by the service and by the database", async () => {
    const [d, other] = [await draft(), await draft()];
    await save(other.versionId, { sheets: [walls()] });
    const theirs = (await getTakeoff(manager, other.versionId)).sheets[0]!.id;
    const rule = { lineId: d.lineId, measure: "SHEET", sheet: theirs };
    expect(await code(save(d.versionId, { rules: [rule] }))).toBe("NOT_FOUND");
    expect(await code(save(d.versionId, { sheets: [walls({ id: theirs })] }))).toBe("NOT_FOUND");
    expect(
      await refusedByDb(
        db.$executeRaw`UPDATE "EstimateLine" SET "takeoffMeasure" = 'SHEET', "measureSheetId" = ${theirs} WHERE "id" = ${d.lineId}`,
      ),
    ).toMatch(/foreign key/i);
    expect(
      await refusedByDb(db.$executeRaw`UPDATE "EstimateLine" SET "takeoffMeasure" = 'SHEET' WHERE "id" = ${d.lineId}`),
    ).toMatch(/check constraint/i);
    expect((await line(d.lineId)).measureSheetId).toBeNull();
  });

  it("a sheet goes once no line takes its quantity from it; the line keeps the quantity it had", async () => {
    const d = await draft();
    await save(d.versionId, { sheets: [walls()], rules: [{ lineId: d.lineId, measure: "SHEET", sheet: "walls" }] });
    expect(await code(save(d.versionId, { sheets: [] }))).toBe("MEASURE_SHEET_IN_USE");
    expect((await getTakeoff(manager, d.versionId)).sheets).toHaveLength(1); // refused as a whole
    await save(d.versionId, { sheets: [], rules: [{ lineId: d.lineId, measure: null }] });
    expect(await db.estimateMeasureSheet.count({ where: { versionId: d.versionId } })).toBe(0);
    expect((await line(d.lineId)).qty.toString()).toBe("7.82");
  });

  it("a sheet emptied for another apartment takes the quantity of its line with it, which is asked for in Excel too", async () => {
    const d = await draft();
    await save(d.versionId, { sheets: [walls()], rules: [{ lineId: d.lineId, measure: "SHEET", sheet: "walls" }] });
    const { id } = (await getTakeoff(manager, d.versionId)).sheets[0]!;
    expect(await save(d.versionId, { sheets: [walls({ key: id, id, rows: [] })] })).toEqual({ changed: 1, zero: 1 });
    expect((await line(d.lineId)).qty.toString()).toBe("0");
    // typed meanwhile: a figure in the workbook, not a reference to a total that is not there
    await svc.setQuantities(manager, { versionId: d.versionId, rows: [{ lineId: d.lineId, qty: "6.5" }] });
    const wb = new ExcelJS.Workbook();
    const f = await estimateWorkbook(manager, d.versionId, "internal");
    await wb.xlsx.load(new Uint8Array(f.buf).buffer as ArrayBuffer);
    const item: ExcelJS.Row[] = [];
    wb.getWorksheet("المقايسة")!.eachRow((r) => {
      if (JSON.stringify(r.values).includes(cat.item.nameAr)) item.push(r);
    });
    expect(item[0]!.getCell("D").value).toBe(6.5);
  });

  it("says no to a stale page, to who may not edit, to a unit nobody knows and to a quantity past the column", async () => {
    const d = await draft();
    const old = await revision(d.versionId);
    await save(d.versionId, { sheets: [walls()] });
    const stale = takeoffInput.parse({ versionId: d.versionId, expectedRevision: old, rooms: [], sheets: [] });
    expect(await code(saveTakeoff(manager, stale))).toBe("STALE");
    for (const ctx of [accountant, engineer]) expect(await code(save(d.versionId, {}, ctx))).toBe("FORBIDDEN");
    expect(await code(save(d.versionId, { sheets: [walls({ unitCode: "فدان", rows: [{ count: "3" }] })] }))).toBe(
      "IMPORT_UNKNOWN_UNIT",
    );
    const huge = walls({ key: "h", rows: [row("9999999", "9999999")] });
    const rules = [{ lineId: d.lineId, measure: "SHEET", sheet: "h" }];
    expect(await code(save(d.versionId, { sheets: [huge], rules }))).toBe("QTY_TOO_LARGE");
    expect(() => takeoffInput.parse({ ...stale, sheets: [walls({ rows: [{ label: "كلام" }] })] })).toThrow("ROW_EMPTY");
    // a height in a list of areas would be kept and never counted
    const tall = [walls({ rows: [{ length: "3.5", height: "2.8" }] })];
    expect(() => takeoffInput.parse({ ...stale, sheets: tall })).toThrow("SIZE_NOT_OF_UNIT");
  });

  it("a sent version keeps its sheets, rows and openings, whatever writes to them", async () => {
    const d = await draft();
    await save(d.versionId, {
      rooms: [
        {
          nameAr: "غرفة",
          kind: "BEDROOM",
          length: "4",
          width: "3",
          openings: [{ kind: "WINDOW", width: "1", height: "1" }],
        },
      ],
      sheets: [walls()],
      rules: [{ lineId: d.lineId, measure: "SHEET", sheet: "walls" }],
    });
    await send(d.versionId);
    expect(await code(save(d.versionId, { sheets: [walls()] }))).toBe("LOCKED");
    const id = (await getTakeoff(manager, d.versionId)).sheets[0]!.id;
    const room = await db.estimateRoom.findFirstOrThrow({ where: { versionId: d.versionId } });
    for (const write of [
      db.$executeRaw`UPDATE "EstimateMeasureSheet" SET "nameAr" = 'x' WHERE "id" = ${id}`,
      db.$executeRaw`DELETE FROM "EstimateMeasureSheet" WHERE "id" = ${id}`,
      db.$executeRaw`UPDATE "EstimateMeasureRow" SET "length" = 9 WHERE "sheetId" = ${id}`,
      db.$executeRaw`DELETE FROM "EstimateMeasureRow" WHERE "sheetId" = ${id}`,
      db.$executeRaw`INSERT INTO "EstimateMeasureRow" ("id", "sheetId", "length") VALUES (${`x-${id}`}, ${id}, 3)`,
      db.$executeRaw`UPDATE "EstimateRoomOpening" SET "width" = 9 WHERE "roomId" = ${room.id}`,
      db.$executeRaw`DELETE FROM "EstimateRoomOpening" WHERE "roomId" = ${room.id}`,
    ])
      expect(await refusedByDb(write)).toBe("immutable");
  });

  it("a new version, a copy and a template each have sheets of their own, and their lines point at those", async () => {
    const d = await draft();
    await save(d.versionId, {
      rooms: [
        {
          nameAr: "حمام الماستر",
          kind: "BATHROOM",
          length: "2",
          width: "2",
          openings: [{ kind: "DOOR", width: "0.8", height: "2.2" }],
        },
      ],
      sheets: [walls()],
      rules: [{ lineId: d.lineId, measure: "SHEET", sheet: "walls" }],
    });
    const tiles = await d.add((await fixedItem("سيراميك أرضيات", "m2", "300")).id);
    await save(d.versionId, {
      rooms: (await getTakeoff(manager, d.versionId)).rooms.map((r) => ({ ...r, id: undefined })),
      rules: [{ lineId: tiles, measure: "FLOOR_AREA", names: ["حمام الماستر"] }],
    });
    const template = await svc.saveAsTemplate(manager, { versionId: d.versionId, title: "قالب بكشوف" });
    const { clientId } = await db.estimate.findUniqueOrThrow({ where: { id: d.estimateId } });
    const copy = await svc.createEstimate(manager, {
      from: { kind: "copy", versionId: d.versionId },
      title: "شقة تانية",
      regionId: cat.region.id,
      clientId,
    });
    await send(d.versionId);
    const next = await svc.createNextVersion(manager, d.estimateId);
    const templateVersion = await db.estimateVersion.findFirstOrThrow({ where: { estimateId: template.templateId } });
    const mine = (await linesOf(d.versionId))[0]!.measureSheetId;
    for (const versionId of [templateVersion.id, copy.versionId, next.versionId]) {
      const [wall, tile] = await linesOf(versionId);
      expect(wall!.measureSheet).toMatchObject({ versionId, nameAr: "مباني نص طوبة" });
      expect(wall!.measureSheetId).not.toBe(mine);
      expect(tile!.takeoffRoomNames).toEqual(["حمام الماستر"]);
      const dto = await getTakeoff(manager, versionId);
      const quantities = [wall, tile].map((l) => l!.qty.toString());
      if (versionId === templateVersion.id) {
        // for any apartment: the sheet is there to be filled, the rooms and what they gave are the client's
        expect([dto.sheets[0]!.rows, dto.rooms, quantities]).toEqual([[], [], ["0", "0"]]);
        continue;
      }
      expect(quantities).toEqual(["7.82", "4"]);
      expect(dto.sheets[0]!.rows).toHaveLength(2);
      expect(dto.rooms[0]!.openings).toEqual([{ kind: "DOOR", count: 1, width: "0.8", height: "2.2" }]);
    }
    await svc.deleteTemplate(manager, template.templateId);
    expect(await db.estimateMeasureSheet.count({ where: { versionId: templateVersion.id } })).toBe(0);
  });

  it("another apartment starts from the lines alone: metres at zero until its own take-off, counts as they were", async () => {
    const d = await draft();
    const doors = await d.add((await fixedItem("باب خشب", "pcs", "4000")).id, "3");
    const counted = await d.add((await fixedItem("مقبض باب", "pcs", "250")).id, "9");
    await save(d.versionId, {
      rooms: [{ nameAr: "غرفة", kind: "BEDROOM", length: "4", width: "3", doorCount: 2, doorWidth: "0.9" }],
      sheets: [walls()],
      rules: [
        { lineId: d.lineId, measure: "SHEET", sheet: "walls" },
        { lineId: counted, measure: "DOOR_COUNT" },
      ],
    });
    expect((await line(counted)).qty.toString()).toBe("2");
    // typed beside a measured one: that was the other apartment's figure
    await svc.setQuantities(manager, { versionId: d.versionId, rows: [{ lineId: d.lineId, qty: "50" }] });
    const e = await svc.createEstimate(manager, {
      from: { kind: "copy", versionId: d.versionId },
      title: "شقة جديدة بملف حصر",
      regionId: cat.region.id,
      clientId: (await newClient()).id,
      unmeasured: true,
    });
    const dto = await getTakeoff(manager, e.versionId);
    expect(dto.rooms).toEqual([]);
    expect(dto.sheets).toMatchObject([{ nameAr: "مباني نص طوبة", rows: [] }]);
    const [wall, door, handle] = await linesOf(e.versionId);
    expect([wall!.qty.toString(), wall!.qtyManual, wall!.lineTotal.toString()]).toEqual(["0", false, "0"]);
    expect(wall!.components.every((c) => c.totalQty.isZero() && c.totalCost.isZero())).toBe(true);
    // the handles were counted from the other apartment's doors
    expect([door!.qty.toString(), handle!.qty.toString()]).toEqual(["3", "0"]);
    expect(await code(svc.submitForReview(manager, e.versionId))).toBe("ZERO_QUANTITIES");
    // the file of the same office names its sheets the same way: they fill, and the lines are measured
    const { id } = dto.sheets[0]!;
    const rooms = [{ nameAr: "غرفة", kind: "BEDROOM", length: "5", width: "3", doorCount: 1, doorWidth: "0.9" }];
    await save(e.versionId, { rooms, sheets: [walls({ key: id, id, rows: [row("5", "3")] })] });
    expect((await linesOf(e.versionId)).map((l) => l.qty.toString())).toEqual(["15", "3", "1"]);
    await svc.submitForReview(manager, e.versionId);
    // the estimate it came from is as it was
    expect((await line(d.lineId)).qty.toString()).toBe("50");
    expect((await line(doors)).qty.toString()).toBe("3");
  });

  describe("one route for the office's workbooks", () => {
    const workbook = async (fill: (wb: ExcelJS.Workbook) => void) => {
      const wb = new ExcelJS.Workbook();
      fill(wb);
      return new File([(await wb.xlsx.writeBuffer()) as ArrayBuffer], "حصر تجريبي.xlsx");
    };
    const estimate = (wb: ExcelJS.Workbook, state: "visible" | "hidden" = "visible", name = "المقايسة") =>
      wb
        .addWorksheet(name, { state })
        .addRows([
          ["البند", "الوحدة", "الكمية", "الفئة", "الإجمالي"],
          ["أعمال المباني"],
          ["مباني نصف طوبة", "م²", 21, 430.5, 9040.5],
          ["أعمال الجبس"],
          ["أسقف جبس بورد", "م²", 10, 200, 2000],
        ]);
    const measures = (wb: ExcelJS.Workbook) =>
      wb.addWorksheet("مباني").addRows([
        ["المكان", "الطول", "الارتفاع", "الاجمالي"],
        ["الريسبشن", 3.5, 2.8, 9.8],
        ["الطرقة", 2, 2.8, 5.6],
        ["المطبخ", 2, 2.8, 5.6],
        ["الاجمالي", null, null, 25],
      ]);
    const post = async (file: File | null, ctx: Ctx = manager, fields: Record<string, string> = {}) => {
      who.ctx = ctx;
      const body = new FormData();
      if (file) body.set("file", file);
      for (const [k, v] of Object.entries(fields)) body.set(k, v);
      const res = await importRoute(new Request("http://x/api/estimates/import", { method: "POST", body }), {
        params: Promise.resolve({}),
      });
      return { status: res.status, body: await res.json() };
    };

    it("says which kind a file is and gives back what is in it, writing nothing", async () => {
      const before = await db.estimate.count();
      const both = await workbook((wb) => {
        measures(wb);
        estimate(wb);
        estimate(wb, "hidden", "عميل قديم");
      });
      const { body } = await post(both);
      expect(body.data.kind).toBe("TAKEOFF"); // three measured rows against two lines
      expect(body.data.takeoff.sheets).toMatchObject([{ nameAr: "مباني", unitCode: "m2" }]);
      expect(body.data.takeoff.checks).toEqual([
        { tab: "مباني", what: "مباني", file: "25", ours: "21", taken: "OURS" },
      ]);
      // what is hidden in Excel is not offered as the estimate
      expect(body.data.estimate.sheets).toEqual([{ name: "المقايسة", lines: 2 }]);
      const alone = await post(await workbook((wb) => estimate(wb)));
      expect(alone.body.data).toMatchObject({ kind: "ESTIMATE", takeoff: null, estimate: { sheet: "المقايسة" } });
      expect(await db.estimate.count()).toBe(before);
    });

    it("a line hidden in the file is marked, and one the person leaves out is not written", async () => {
      const file = await workbook((wb) => {
        estimate(wb);
        wb.getWorksheet("المقايسة")!.getRow(5).hidden = true;
      });
      const read = await post(file);
      expect(read.body.data.estimate.lines).toMatchObject([{ row: 3 }, { row: 5, hidden: true }]);
      expect(read.body.data.estimate.lines[0].hidden).toBeUndefined();
      const fields = { commit: "1", target: "TEMPLATE", title: "قالب من ملف", regionId: cat.region.id };
      const all = await post(file, manager, fields);
      expect(all.body.data.lines).toBe(2);
      const some = await post(file, manager, { ...fields, leave: "[5]" });
      expect(some.body.data.lines).toBe(1);
      const written = await linesOf(some.body.data.versionId);
      expect(written.map((l) => l.descriptionSnapshotAr)).toEqual(["مباني نصف طوبة"]);
      const none = await post(file, manager, { ...fields, leave: "[3,5]" });
      expect(none.body.details[0].message).toBe("ESTIMATE_EMPTY");
      expect((await post(file, manager, { ...fields, leave: "all" })).status).toBe(422);
    });

    it("only who edits estimates may send one, and a file with neither says so", async () => {
      const file = await workbook(measures);
      for (const ctx of [accountant, engineer]) expect((await post(file, ctx)).status).toBe(403);
      const empty = await workbook((wb) => wb.addWorksheet("كلام").addRow(["ملاحظات"]));
      expect((await post(empty)).body.details[0].message).toBe("IMPORT_NO_TABLE");
      expect((await post(null)).body.details[0].message).toBe("IMPORT_NO_FILE");
      const fake = new File(["not a zip"], "x.xlsx");
      expect((await post(fake)).body.details[0].message).toBe("IMPORT_BAD_TYPE");
      // a take-off has no lines to commit: the take-off page saves it
      const fields = { commit: "1", target: "ESTIMATE", title: "حصر", regionId: cat.region.id };
      expect((await post(file, manager, fields)).body.details[0].message).toBe("IMPORT_NO_TABLE");
    });
  });
});
