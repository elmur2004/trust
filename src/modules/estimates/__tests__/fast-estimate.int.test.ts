/**
 * The fast estimate against Postgres: take-off from rooms, what the client buys, comparing versions, and an estimate
 * read from Excel (docs/modules/03-estimates-boq.md → Acceptance, "Fast estimate").
 */
import ExcelJS from "exceljs";
import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { D } from "@/lib/money";
import { todayCairo } from "@/lib/time";
import { decide } from "@/modules/approvals/service";
import { getSettings } from "@/modules/settings/service";
import { buildBrickCatalog } from "@/test/fixtures/catalog";
import { buildUser } from "@/test/fixtures/users";
import { findTable, parseEstimate, readWorkbook, type ImportedLine } from "../import/parse";
import { importEstimate, matchLines } from "../import/service";
import { buildEstimatePdfData } from "../pdf-data";
import { getPurchases } from "../purchases/repo";
import { paymentInput, purchaseInput } from "../purchases/schema";
import * as buy from "../purchases/service";
import { getEditor } from "../repo";
import { importInput, takeoffInput } from "../schema";
import * as svc from "../service";
import { saveTakeoff } from "../takeoff-service";
import { getComparison, getTakeoff, versionHead } from "../work-repo";
import { estimateWorkbook } from "../xlsx";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    const { body } = toProblem(e);
    return (body.details as { message: string }[] | undefined)?.[0]?.message ?? body.code;
  }
};
/** What a raw UPDATE outside the services is told by the database. */
const refusedByDb = (p: Promise<unknown>) =>
  p.then(
    () => "OK",
    (e: Error) => /immutable|check constraint|zero/i.exec(e.message)?.[0].toLowerCase() ?? e.message,
  );

describe("fast estimate (real Postgres)", () => {
  let manager: Ctx;
  let accountant: Ctx;
  let engineer: Ctx;
  let cat: Awaited<ReturnType<typeof buildBrickCatalog>>;
  let boss: PgBoss;
  let n = 0;

  const newClient = () =>
    db.client.create({
      data: {
        code: `CL-F-${++n}-${Date.now()}`,
        name: "عميلة تجريبية",
        phone: `0107000${1000 + n}`,
        address: "العبور",
      },
    });
  const fixedItem = (nameAr: string, price: string, extra: object = {}) =>
    db.catalogItem.create({
      data: {
        nameAr,
        categoryId: cat.category.id,
        unitId: cat.units.m2!,
        searchKey: nameAr,
        pricingMode: "FIXED",
        fixedUnitPrice: price,
        ...extra,
      },
    });
  const revision = async (id: string) => (await db.estimateVersion.findUniqueOrThrow({ where: { id } })).editRevision;
  const line = (id: string) => db.estimateLine.findUniqueOrThrow({ where: { id }, include: { components: true } });
  const version = (id: string) => db.estimateVersion.findUniqueOrThrow({ where: { id } });

  async function draft(clientId?: string) {
    const e = await svc.createEstimate(manager, {
      from: { kind: "blank" },
      title: "شقة سريعة",
      regionId: cat.region.id,
      clientId: clientId ?? (await newClient()).id,
      areaM2: "120",
    });
    const { sectionId } = await svc.addSection(manager, { versionId: e.versionId, titleAr: "مباني" });
    const { lineId } = await svc.addLine(manager, {
      versionId: e.versionId,
      sectionId,
      catalogItemId: cat.item.id,
      qty: "10",
      clientSuppliedMaterials: false,
    });
    return { ...e, sectionId, lineId };
  }
  const room = (extra: object = {}) => ({
    nameAr: "غرفة نوم",
    kind: "BEDROOM" as const,
    length: "4",
    width: "3",
    height: "3",
    doorCount: "1",
    doorWidth: "0.9",
    doorHeight: "2",
    ...extra,
  });
  const takeoff = async (versionId: string, rooms: object[], rules: object[] = []) =>
    saveTakeoff(manager, takeoffInput.parse({ versionId, expectedRevision: await revision(versionId), rooms, rules }));
  async function approve(versionId: string) {
    await svc.submitForReview(manager, versionId);
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: versionId, status: "PENDING" } });
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
  }
  const send = async (versionId: string) => {
    await approve(versionId);
    await svc.sendVersion(manager, versionId);
  };
  const paper = (estimateId: string, extra: object) =>
    buy.savePurchase(
      manager,
      purchaseInput.parse({ estimateId, kind: "INVOICE", supplierName: "معرض السيراميك", lines: [], ...extra }),
    );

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

  it("rooms give the linked lines their quantity, their materials and the total; a typed one stays", async () => {
    const d = await draft();
    const { lineId: typed } = await svc.addLine(manager, {
      versionId: d.versionId,
      sectionId: d.sectionId,
      catalogItemId: cat.item.id,
      qty: "7",
      clientSuppliedMaterials: false,
    });
    const r = await takeoff(
      d.versionId,
      [room()],
      [
        { lineId: d.lineId, measure: "WALL_AREA", factor: "1.05", extra: "0.5" },
        { lineId: typed, measure: "FLOOR_AREA", manual: true },
      ],
    );
    expect(r).toEqual({ changed: 1, zero: 0 });
    // (2 × (4 + 3) × 3 − 0.9 × 2) × 1.05 + 0.5 = 40.2 × 1.05 + 0.5
    const l = await line(d.lineId);
    expect(l.qty.toString()).toBe("42.71");
    expect(l.lineTotal.eq(D(l.computedUnitPrice).times("42.71").toDecimalPlaces(2))).toBe(true);
    // bricks: 55 per m² + 5% waste
    expect(l.components.find((c) => c.materialId === cat.materials.brick.id)!.totalQty.toString()).toBe("2466.503");
    expect((await line(typed)).qty.toString()).toBe("7");

    // a bigger room moves the linked line only
    await takeoff(d.versionId, [room({ length: "5" })]);
    expect((await line(d.lineId)).qty.toString()).toBe("49.01");
    expect((await line(typed)).qty.toString()).toBe("7");

    // typing over a measured quantity keeps what was typed until it is measured again
    await svc.setQuantities(manager, { versionId: d.versionId, rows: [{ lineId: d.lineId, qty: "50" }] });
    await takeoff(d.versionId, [room({ length: "6" })]);
    expect((await line(d.lineId)).qty.toString()).toBe("50");
    const ed = (await getEditor(manager, d.versionId))!;
    expect(ed.sections[0]!.lines[0]).toMatchObject({ measured: true, qtyManual: true });
    expect(ed.version.hasRooms).toBe(true);
    expect((await getTakeoff(manager, d.versionId)).rooms).toMatchObject([{ nameAr: "غرفة نوم", length: "6" }]);
  });

  it("an item with a usual take-off needs no quantity; the area of the unit feeds the lines measured by it", async () => {
    const d = await draft();
    const paint = await fixedItem(`دهان بلاستيك ${cat.tag}`, "60", {
      takeoffMeasure: "WALLS_AND_CEILING",
      takeoffFactor: "1",
    });
    const clean = await fixedItem(`نظافة الوحدة ${cat.tag}`, "10", { takeoffMeasure: "UNIT_AREA", takeoffFactor: "1" });
    const add = (catalogItemId: string, qty?: string) =>
      svc.addLine(manager, {
        versionId: d.versionId,
        sectionId: d.sectionId,
        catalogItemId,
        qty,
        clientSuppliedMaterials: false,
      });
    expect(await code(add(paint.id))).toBe("QTY_POSITIVE"); // no rooms yet: nothing to measure
    // typed before there are rooms: it fills the line until the rooms measure it
    const early = await add(paint.id, "33");
    expect(await line(early.lineId)).toMatchObject({ takeoffMeasure: "WALLS_AND_CEILING", qtyManual: false });
    await svc.updateLine(manager, { lineId: early.lineId, qty: "35" });
    const chips = async () =>
      (await getEditor(manager, d.versionId))!.sections[0]!.lines.filter((l) => l.id === early.lineId).map((l) => [
        l.qty,
        l.measured,
        l.qtyManual,
      ])[0];
    expect(await chips()).toEqual(["35", false, false]);
    await takeoff(d.versionId, [room()]);
    expect(await chips()).toEqual(["52.2", true, false]);
    // typed beside a measured one, it is the person's own figure
    const own = await add(paint.id, "10");
    expect(await line(own.lineId)).toMatchObject({ qtyManual: true });
    expect((await line((await add(paint.id)).lineId)).qty.toString()).toBe("52.2"); // 40.2 + 12
    const { lineId } = await add(clean.id);
    expect((await line(lineId)).qty.toString()).toBe("120");
    await svc.updateHeader(manager, {
      versionId: d.versionId,
      expectedRevision: await revision(d.versionId),
      areaM2: "140",
    });
    expect((await line(lineId)).qty.toString()).toBe("140");
  });

  it("a line with no quantity can't be submitted, not even around the service; removing it lets the estimate go", async () => {
    const d = await draft();
    const { lineId } = await svc.addLine(manager, {
      versionId: d.versionId,
      sectionId: d.sectionId,
      catalogItemId: cat.item.id,
      qty: "5",
      clientSuppliedMaterials: false,
    });
    const r = await takeoff(d.versionId, [room()], [{ lineId, measure: "FLOOR_AREA", rooms: ["KITCHEN"] }]);
    expect(r.zero).toBe(1);
    expect(await code(svc.submitForReview(manager, d.versionId))).toBe("ZERO_QUANTITIES");
    expect(
      await refusedByDb(
        db.$executeRaw`UPDATE "EstimateVersion" SET "status" = 'IN_REVIEW', "submittedAt" = now() WHERE "id" = ${d.versionId}`,
      ),
    ).not.toBe("OK");
    expect(await svc.removeZeroLines(manager, d.versionId)).toEqual({ removed: 1 });
    await svc.submitForReview(manager, d.versionId);
    expect((await version(d.versionId)).status).toBe("IN_REVIEW");
  });

  it("rooms are frozen with the version, and only who edits estimates may change them", async () => {
    const d = await draft();
    await takeoff(d.versionId, [room()], [{ lineId: d.lineId, measure: "FLOOR_AREA" }]);
    const old = await revision(d.versionId);
    await svc.updateHeader(manager, { versionId: d.versionId, expectedRevision: old, notes: "حد تاني" });
    expect(
      await code(
        saveTakeoff(manager, takeoffInput.parse({ versionId: d.versionId, expectedRevision: old, rooms: [room()] })),
      ),
    ).toBe("STALE");
    for (const ctx of [accountant, engineer])
      expect(
        await code(
          saveTakeoff(
            ctx,
            takeoffInput.parse({ versionId: d.versionId, expectedRevision: await revision(d.versionId), rooms: [] }),
          ),
        ),
      ).toBe("FORBIDDEN");
    const other = await draft();
    expect(await code(takeoff(d.versionId, [room()], [{ lineId: other.lineId, measure: "FLOOR_AREA" }]))).toBe(
      "NOT_FOUND",
    );
    await send(d.versionId);
    expect(await code(takeoff(d.versionId, [room({ length: "9" })]))).toBe("LOCKED");
    expect(
      await refusedByDb(db.$executeRaw`UPDATE "EstimateRoom" SET "length" = 9 WHERE "versionId" = ${d.versionId}`),
    ).toBe("immutable");
  });

  it("versions keep the rooms and know the same line; the comparison shows the saving, to the piastre", async () => {
    const d = await draft();
    await takeoff(d.versionId, [room()], [{ lineId: d.lineId, measure: "WALL_AREA" }]); // 40.2
    await svc.setLineBasis(manager, { lineId: d.lineId, basis: "حوائط الغرفة بخصم الباب" });
    await send(d.versionId);
    const v1 = await version(d.versionId);
    const v2 = await svc.createNextVersion(manager, d.estimateId);
    expect((await getTakeoff(manager, v2.versionId)).rooms).toHaveLength(1);
    const [copy] = await db.estimateLine.findMany({ where: { versionId: v2.versionId } });
    expect(copy).toMatchObject({ lineKey: d.lineId, basis: "حوائط الغرفة بخصم الباب", takeoffMeasure: "WALL_AREA" });
    await takeoff(v2.versionId, [room({ height: "2.7" })]); // 14 × 2.7 − 1.8 = 36
    await svc.duplicateLine(manager, copy!.id);

    const c = await getComparison(manager, { estimateId: d.estimateId, from: 1, to: 2 });
    expect(c.rows.map((r) => [r.change, r.before.qty, r.after.qty])).toEqual([
      ["qty", "40.2", "36"],
      ["new", null, "36"],
    ]);
    const now = await version(v2.versionId);
    expect(c.savings.total).toBe(v1.grandTotal.minus(now.grandTotal).toFixed(2));
    expect(c.savings.works).toBe(v1.directCost.minus(now.directCost).toFixed(2));
    expect(c.rows[0]!.basis).toBe("حوائط الغرفة بخصم الباب");
    // the basis is the office's own: who doesn't see costs doesn't see it
    expect((await getComparison(accountant, { estimateId: d.estimateId, from: 1, to: 2 })).rows[0]!.basis).toBeNull();
    expect((await getEditor(accountant, v2.versionId))!.sections[0]!.lines[0]!.basis).toBeNull();

    // the third version still knows which line it is
    await svc.removeZeroLines(manager, v2.versionId);
    await send(v2.versionId);
    const v3 = await svc.createNextVersion(manager, d.estimateId);
    const keys = (await db.estimateLine.findMany({ where: { versionId: v3.versionId } })).map((l) => l.lineKey);
    expect(keys).toContain(d.lineId);
    expect(new Set(keys).size).toBe(2);
    expect((await versionHead(manager, d.estimateId, 3))!.versions).toHaveLength(3);
  });

  it("a copy for the same client keeps the rooms; another's gets the lines and prices, and nothing of this one's", async () => {
    const mine = (await newClient()).id;
    const d = await draft(mine);
    const add = async (qty: string) =>
      (
        await svc.addLine(manager, {
          versionId: d.versionId,
          sectionId: d.sectionId,
          catalogItemId: cat.item.id,
          qty,
          clientSuppliedMaterials: false,
        })
      ).lineId;
    const [typed, whole, waiting, free] = [await add("7"), await add("1"), await add("9"), await add("5")];
    // two metres more for a corner of this apartment
    await takeoff(
      d.versionId,
      [room()],
      [
        { lineId: d.lineId, measure: "FLOOR_AREA", extra: "2" },
        { lineId: typed, measure: "WALL_AREA", manual: true },
        { lineId: whole, measure: "UNIT_AREA" },
      ],
    );
    const empty = { key: "s", nameAr: "كشف لسه فاضي", unitCode: "m2", rows: [] };
    await saveTakeoff(
      manager,
      takeoffInput.parse({
        versionId: d.versionId,
        expectedRevision: await revision(d.versionId),
        rooms: [room()],
        sheets: [empty],
        rules: [{ lineId: waiting, measure: "SHEET", sheet: "s" }],
      }),
    );
    await paper(d.estimateId, {
      lines: [{ descriptionAr: "بورسلين", qty: "10", unitPrice: "300", lineKey: d.lineId }],
    });
    expect((await version(d.versionId)).clientMaterialsTotal.toFixed(2)).toBe("3000.00");
    await svc.updateHeader(manager, {
      versionId: d.versionId,
      expectedRevision: await revision(d.versionId),
      notes: "التسليم قبل سفر المدام",
    });
    await svc.setLineClientNote(manager, { lineId: free, note: "زي ما اتفقنا في الزيارة" });
    const { "estimate.materialsNote": usual } = await getSettings(db, ["estimate.materialsNote"]);
    await svc.setLineClientNote(manager, { lineId: waiting, note: usual });
    const t = await svc.saveAsTemplate(manager, { versionId: d.versionId, title: "قالب بغرف" });
    const copy = { kind: "copy" as const, versionId: d.versionId };
    const template = { kind: "template" as const, templateId: t.templateId };
    const other = (await newClient()).id;
    for (const [from, clientId, areaM2, qty] of [
      [copy, mine, "120", ["14", "7", "120", "9", "5"]],
      // the same client's copy without the area: what it had measured is not there any more
      [copy, mine, undefined, ["14", "7", "0", "9", "5"]],
      // measured from the first apartment, typed over or not, is not a figure of this one
      [copy, other, "90", ["0", "0", "90", "9", "5"]],
      [copy, undefined, undefined, ["0", "0", "0", "9", "5"]],
      [template, other, undefined, ["0", "0", "0", "9", "5"]],
      [template, mine, "90", ["0", "0", "90", "9", "5"]],
    ] as const) {
      const input = { from, title: "شقة تانية", regionId: cat.region.id, clientId, areaM2 };
      const e = await svc.createEstimate(manager, input);
      const same = from === copy && clientId === mine;
      expect(e.linked).toBe(4);
      const v = await version(e.versionId);
      expect(v.clientMaterialsTotal.isZero()).toBe(true);
      expect(await db.clientPurchase.count({ where: { estimateId: e.estimateId } })).toBe(0);
      // the rooms are drawn on the cover of the client's file, and the notes stand under the conditions
      const pdf = await buildEstimatePdfData(db, e.versionId, "client-summary");
      expect([pdf.plan.length, pdf.notes]).toEqual(same ? [1, "التسليم قبل سفر المدام"] : [0, null]);
      const ls = await db.estimateLine.findMany({
        where: { versionId: e.versionId },
        orderBy: { sortOrder: "asc" },
        include: { components: true },
      });
      expect(ls.map((l) => l.qty.toString())).toEqual(qty);
      for (const l of ls.filter((x) => x.qty.isZero()))
        expect(l.lineTotal.isZero() && l.components.every((c) => c.totalQty.isZero())).toBe(true);
      expect(ls[0]).toMatchObject({ takeoffMeasure: "FLOOR_AREA" });
      expect(ls[0]!.takeoffExtra.toString()).toBe(same ? "2" : "0");
      expect(ls[1]!.qtyManual).toBe(same);
      expect(ls.slice(3).map((l) => l.clientNote)).toEqual([usual, same ? "زي ما اتفقنا في الزيارة" : null]);
    }
    // what is typed on a template is for every client
    const [, , , , standard] = await db.estimateLine.findMany({
      where: { versionId: t.versionId },
      orderBy: { sortOrder: "asc" },
    });
    await svc.setLineClientNote(manager, { lineId: standard!.id, note: "شامل النقل" });
    const made = await svc.createEstimate(manager, { from: template, title: "شقة", regionId: cat.region.id });
    expect(await db.estimateLine.count({ where: { versionId: made.versionId, clientNote: "شامل النقل" } })).toBe(1);
  });

  it("rooms measured before there was a client are not copied to one; the estimate itself is given to them", async () => {
    const e = await svc.createEstimate(manager, {
      from: { kind: "blank" },
      title: "معاينة من غير عميل",
      regionId: cat.region.id,
    });
    await takeoff(e.versionId, [room()]);
    const { id: clientId } = await newClient();
    for (const to of [clientId, undefined]) {
      const c = await svc.createEstimate(manager, {
        from: { kind: "copy", versionId: e.versionId },
        title: "نسخة",
        regionId: cat.region.id,
        clientId: to,
      });
      expect((await getTakeoff(manager, c.versionId)).rooms).toEqual([]);
    }
    const expectedRevision = await revision(e.versionId);
    await svc.updateHeader(manager, { versionId: e.versionId, expectedRevision, clientId });
    expect((await getTakeoff(manager, e.versionId)).rooms).toHaveLength(1);
  });

  it("a related item the rooms give nothing keeps the quantity it was added with", async () => {
    const d = await draft();
    const extra = { takeoffMeasure: "WALL_TILES", takeoffRooms: ["BATHROOM"], takeoffFactor: "1" };
    const primer = await fixedItem(`برايمر ${cat.tag}`, "25", extra);
    await db.itemBundle.create({ data: { parentItemId: cat.item.id, childItemId: primer.id, qtyRatio: "0.5" } });
    await takeoff(d.versionId, [room()]);
    expect(await svc.addBundle(manager, { lineId: d.lineId, childItemIds: [primer.id] })).toEqual({ added: 1 });
    const own = () => db.estimateLine.findFirstOrThrow({ where: { versionId: d.versionId, catalogItemId: primer.id } });
    expect([(await own()).qty.toString(), (await own()).qtyManual]).toEqual(["5", true]);
    await takeoff(d.versionId, [room({ length: "5" })]);
    expect((await own()).qty.toString()).toBe("5");
    await db.itemBundle.deleteMany({ where: { childItemId: primer.id } });
  });

  it("a typical apartment is saved with its rooms when that is asked for", async () => {
    const d = await draft();
    await takeoff(d.versionId, [room()], [{ lineId: d.lineId, measure: "FLOOR_AREA" }]);
    const input = { versionId: d.versionId, title: "شقة نموذجية", keepRooms: true };
    const t = await svc.saveAsTemplate(manager, input);
    const again = await svc.saveAsTemplate(manager, { versionId: t.versionId, title: "نسخة من القالب" });
    for (const templateId of [t.templateId, again.templateId]) {
      const e = await svc.createEstimate(manager, {
        from: { kind: "template", templateId },
        title: "شقة زيها",
        regionId: cat.region.id,
        clientId: (await newClient()).id,
      });
      expect((await getTakeoff(manager, e.versionId)).rooms).toMatchObject([{ nameAr: "غرفة نوم", length: "4" }]);
    }
  });

  it("rooms and extras typed on a template are in every estimate made from it, unless a file measures it", async () => {
    const d = await draft();
    const t = await svc.saveAsTemplate(manager, { versionId: d.versionId, title: "قالب استوديو" });
    const [l] = await db.estimateLine.findMany({ where: { versionId: t.versionId } });
    await takeoff(t.versionId, [room()], [{ lineId: l!.id, measure: "FLOOR_AREA", extra: "1" }]);
    const start = async (unmeasured: boolean) => {
      const e = await svc.createEstimate(manager, {
        from: { kind: "template", templateId: t.templateId },
        title: "استوديو",
        regionId: cat.region.id,
        clientId: (await newClient()).id,
        unmeasured,
      });
      const [own] = await db.estimateLine.findMany({ where: { versionId: e.versionId } });
      const rooms = await db.estimateRoom.count({ where: { versionId: e.versionId } });
      return [rooms, own!.qty.toString(), own!.takeoffExtra.toString()];
    };
    expect(await start(false)).toEqual([1, "13", "1"]);
    expect(await start(true)).toEqual([0, "0", "1"]);
  });

  it("a line that loses what it was measured from goes to zero; one that never had it keeps its quantity", async () => {
    const d = await draft();
    const paint = await fixedItem(`دهان ${cat.tag}`, "60");
    const add = async (qty: string) =>
      (
        await svc.addLine(manager, {
          versionId: d.versionId,
          sectionId: d.sectionId,
          catalogItemId: paint.id,
          qty,
          clientSuppliedMaterials: false,
        })
      ).lineId;
    const [whole, typed, later] = [await add("1"), await add("7"), await add("9")];
    const qty = () => Promise.all([d.lineId, whole, typed, later].map(async (id) => (await line(id)).qty.toString()));
    await takeoff(
      d.versionId,
      [room()],
      [
        { lineId: d.lineId, measure: "FLOOR_AREA" },
        { lineId: whole, measure: "UNIT_AREA" },
        { lineId: typed, measure: "FLOOR_AREA", manual: true },
      ],
    );
    expect(await qty()).toEqual(["12", "120", "7", "9"]);
    expect(await takeoff(d.versionId, [])).toEqual({ changed: 1, zero: 1 });
    expect(await qty()).toEqual(["0", "120", "7", "9"]);
    expect((await line(d.lineId)).components.every((c) => c.totalQty.isZero() && c.totalCost.isZero())).toBe(true);
    // linked while there is nothing to measure: the quantity typed waits for the rooms
    await takeoff(d.versionId, [], [{ lineId: later, measure: "WALL_AREA" }]);
    expect(await qty()).toEqual(["0", "120", "7", "9"]);
    await svc.updateHeader(manager, {
      versionId: d.versionId,
      expectedRevision: await revision(d.versionId),
      areaM2: null,
    });
    expect(await qty()).toEqual(["0", "0", "7", "9"]);
    expect(await code(svc.submitForReview(manager, d.versionId))).toBe("ZERO_QUANTITIES");
    // typed over a measured one, a figure is of that apartment, also when its rooms are gone since
    const other = await svc.createEstimate(manager, {
      from: { kind: "copy", versionId: d.versionId },
      title: "شقة تانية",
      regionId: cat.region.id,
    });
    const template = await svc.saveAsTemplate(manager, { versionId: d.versionId, title: "قالب" });
    for (const { versionId } of [other, template]) {
      const ls = await db.estimateLine.findMany({ where: { versionId }, orderBy: { sortOrder: "asc" } });
      expect(ls.map((l) => [l.qty.toString(), l.qtyManual])).toEqual(["0", "0", "0", "9"].map((q) => [q, false]));
    }
  });

  it("a copy of a sent version is judged by the area it was sent with, not by today's", async () => {
    const start = async (areaM2: string | null) => {
      const d = await draft();
      const area = async (versionId: string, to: string | null) =>
        svc.updateHeader(manager, { versionId, expectedRevision: await revision(versionId), areaM2: to });
      await area(d.versionId, areaM2);
      await takeoff(d.versionId, [], [{ lineId: d.lineId, measure: "UNIT_AREA" }]);
      const sent = (await line(d.lineId)).qty.toString();
      await send(d.versionId);
      const v2 = await svc.createNextVersion(manager, d.estimateId);
      await area(v2.versionId, areaM2 ? null : "150");
      const e = await svc.createEstimate(manager, {
        from: { kind: "copy", versionId: d.versionId },
        title: "شقة تانية",
        regionId: cat.region.id,
        clientId: (await newClient()).id,
      });
      const t = await svc.saveAsTemplate(manager, { versionId: d.versionId, title: "قالب" });
      const of = async (versionId: string) =>
        (await db.estimateLine.findFirstOrThrow({ where: { versionId } })).qty.toString();
      return [sent, await of(e.versionId), await of(t.versionId)];
    };
    expect(await start("120")).toEqual(["120", "0", "0"]);
    // sent without an area, its quantity was typed: nothing measured it
    const typed = (await line((await draft()).lineId)).qty.toString();
    expect(await start(null)).toEqual([typed, typed, typed]);
  });

  it("the client of measured work is changed only when it is said to be theirs", async () => {
    const d = await draft();
    const move = async (clientId: string | null, keepWork?: boolean) =>
      code(
        svc.updateHeader(manager, {
          versionId: d.versionId,
          expectedRevision: await revision(d.versionId),
          clientId,
          keepWork,
        }),
      );
    expect(await move((await newClient()).id)).toBe("OK"); // nothing of anybody's in it yet
    await takeoff(d.versionId, [room()]);
    const right = (await newClient()).id;
    expect(await move(right)).toBe("CLIENT_WORK_STAYS");
    // without a client nobody would be asked whose it is when the next one is chosen
    for (const sure of [false, true]) expect(await move(null, sure)).toBe("CLIENT_WORK_STAYS");
    expect(await move(right, true)).toBe("OK");
    expect(await db.estimateRoom.count({ where: { versionId: d.versionId } })).toBe(1);
    const log = await db.auditLog.findFirstOrThrow({
      where: { action: "estimate.edit", entityType: "Estimate", entityId: d.estimateId },
      orderBy: { at: "desc" },
    });
    expect(log.after).toEqual({ clientId: right, keptWork: true });
  });

  it("notes written for a client are theirs too, unless the new client's are written with the change", async () => {
    for (const [on, notes] of [
      ["estimate", undefined],
      ["estimate", "شامل رفع المخلفات"],
      ["line", undefined],
      ["usual", undefined],
    ] as const) {
      const d = await draft();
      const header = async (over: object) =>
        code(
          svc.updateHeader(manager, {
            versionId: d.versionId,
            expectedRevision: await revision(d.versionId),
            ...over,
          }),
        );
      const { "estimate.materialsNote": usual } = await getSettings(db, ["estimate.materialsNote"]);
      if (on === "estimate") expect(await header({ notes: "التسليم قبل العيد" })).toBe("OK");
      else await svc.setLineClientNote(manager, { lineId: d.lineId, note: on === "line" ? "لون حضرتك" : usual });
      const { id: clientId } = await newClient();
      // the office's usual sentence is written to anybody
      if (notes || on === "usual") expect(await header({ clientId, notes })).toBe("OK");
      else {
        expect(await header({ clientId })).toBe("CLIENT_WORK_STAYS");
        expect(await header({ clientId, keepWork: true })).toBe("OK");
      }
    }
  });

  it("so are a discount and prices agreed with them", async () => {
    for (const agreed of ["discount", "price"]) {
      const d = await draft();
      const header = async (over: object) =>
        code(
          svc.updateHeader(manager, {
            versionId: d.versionId,
            expectedRevision: await revision(d.versionId),
            ...over,
          }),
        );
      if (agreed === "discount") expect(await header({ discountAmount: "10", discountReason: "عميل قديم" })).toBe("OK");
      else await svc.overrideLinePrice(manager, { lineId: d.lineId, unitPrice: "99", reason: "اتفاق" });
      const { id: clientId } = await newClient();
      expect(await header({ clientId })).toBe("CLIENT_WORK_STAYS");
      expect(await header({ clientId, keepWork: true })).toBe("OK");
    }
  });

  it("figures past what a column holds are said to be too large, not an error of the server", async () => {
    const d = await draft();
    const dear = await fixedItem(`بند غالي ${cat.tag}`, "90000000");
    const { lineId } = await svc.addLine(manager, {
      versionId: d.versionId,
      sectionId: d.sectionId,
      catalogItemId: dear.id,
      qty: "1",
      clientSuppliedMaterials: false,
    });
    const type = (id: string, qty: string) =>
      code(svc.setQuantities(manager, { versionId: d.versionId, rows: [{ lineId: id, qty }] }));
    expect(await type(d.lineId, "99999999999")).toBe("QTY_TOO_LARGE"); // 55 bricks for each
    expect(await type(lineId, "99999")).toBe("TOTAL_TOO_LARGE");
    expect((await line(lineId)).qty.toString()).toBe("1");
    // whatever is not checked by name is refused by its column
    const dearest = { lines: [{ descriptionAr: "صنف", qty: "9999999", unitPrice: "9999999" }] };
    expect(await code(paper(d.estimateId, dearest))).toBe("NUMBER_TOO_LARGE");
    expect(await db.clientPurchase.count({ where: { estimateId: d.estimateId } })).toBe(0);
  });

  it("papers land on their lines net of the discount; returns come off, what is not counted does not", async () => {
    const d = await draft();
    const add = async () =>
      (
        await svc.addLine(manager, {
          versionId: d.versionId,
          sectionId: d.sectionId,
          catalogItemId: cat.item.id,
          qty: "1",
          clientSuppliedMaterials: false,
        })
      ).lineId;
    const [a, b, c] = [d.lineId, await add(), await add()];
    const item = (lineKey: string | null, unitPrice: string) => ({
      descriptionAr: "صنف",
      qty: "1",
      unitPrice,
      lineKey,
    });
    // 1,100 of goods for 1,000: 272.73 / 272.73 / 454.54
    const { purchaseId } = await paper(d.estimateId, {
      netTotal: "1000",
      lines: [item(a, "300"), item(b, "300"), item(c, "500")],
    });
    const bought = async () => (await Promise.all([a, b, c].map(line))).map((l) => l.clientMaterialsCost.toFixed(2));
    expect(await bought()).toEqual(["272.73", "272.73", "454.54"]);
    await paper(d.estimateId, { kind: "RETURN", lines: [item(c, "54.54")] });
    await paper(d.estimateId, { state: "DUPLICATE", lines: [item(a, "9999")] });
    await paper(d.estimateId, { state: "NO_VALUE", lines: [] });
    await paper(d.estimateId, { lines: [item(null, "70")] });
    expect(await bought()).toEqual(["272.73", "272.73", "400.00"]);
    expect((await version(d.versionId)).clientMaterialsTotal.toFixed(2)).toBe("945.46");

    // it is not the company's money: the total moves only when supervision is taken on it
    const before = await version(d.versionId);
    expect(before.grandTotal.eq(before.directCost.plus(before.supervisionAmount))).toBe(true);
    await svc.updateHeader(manager, {
      versionId: d.versionId,
      expectedRevision: before.editRevision,
      supervisionPct: "10",
      superviseClientMaterials: true,
    });
    const after = await version(d.versionId);
    expect(after.supervisionAmount.eq(after.directCost.plus("945.46").times("0.1").toDecimalPlaces(2))).toBe(true);
    expect(after.grandTotal.eq(after.directCost.plus(after.supervisionAmount))).toBe(true);
    const pdf = await buildEstimatePdfData(db, d.versionId, "client-summary");
    expect(pdf.totals.clientMaterials).toEqual({
      total: "945.46",
      finishingCost: after.grandTotal.plus("945.46").toFixed(2),
      supervised: true,
    });

    // what a paper says is not typed over; once the paper goes, nothing of it stays
    expect(await code(buy.setClientMaterials(manager, { lineId: a!, amount: "1" }))).toBe("MATERIALS_FROM_PURCHASES");
    await buy.addPurchasePayment(
      manager,
      paymentInput.parse({ purchaseId, date: todayCairo(), amount: "1200", method: "CASH" }),
    );
    const list = await getPurchases(manager, { estimateId: d.estimateId, versionId: d.versionId });
    expect(list.papers.find((p) => p.id === purchaseId)).toMatchObject({
      payState: "over",
      over: "200.00",
      open: "0.00",
    });
    expect(list.totals).toMatchObject({ net: "1015.46", paid: "1200.00", open: "70.00", unassigned: "70.00" });
    expect(await code(buy.deletePurchase(manager, purchaseId))).toBe("PURCHASE_HAS_PAYMENTS");
    await buy.deletePurchasePayment(
      manager,
      (await db.clientPurchasePayment.findFirstOrThrow({ where: { purchaseId } })).id,
    );
    await buy.deletePurchase(manager, purchaseId);
    expect(await bought()).toEqual(["0.00", "0.00", "0.00"]);
    await buy.setClientMaterials(manager, { lineId: a!, amount: "150" });
    expect((await bought())[0]).toBe("150.00");
    expect(await code(paper(d.estimateId, {}))).toBe("PURCHASE_NO_VALUE");
    expect(
      await code(
        buy.savePurchase(
          accountant,
          purchaseInput.parse({
            estimateId: d.estimateId,
            kind: "INVOICE",
            supplierName: "مورد",
            netTotal: "5",
            lines: [],
          }),
        ),
      ),
    ).toBe("FORBIDDEN");
  });

  it("a paper recorded while the version is frozen waits for the next one", async () => {
    const d = await draft();
    await send(d.versionId);
    const frozen = await version(d.versionId);
    await paper(d.estimateId, { lines: [{ descriptionAr: "خلاط", qty: "2", unitPrice: "450.5", lineKey: d.lineId }] });
    const same = await version(d.versionId);
    expect(same.clientMaterialsTotal.isZero()).toBe(true);
    expect(same.contentHash).toBe(frozen.contentHash);
    const v2 = await svc.createNextVersion(manager, d.estimateId);
    expect((await version(v2.versionId)).clientMaterialsTotal.toFixed(2)).toBe("901.00");
  });

  const goods = (lineKey: string | null, unitPrice: string) => ({ descriptionAr: "صنف", qty: "1", unitPrice, lineKey });
  const second = async (d: { versionId: string; sectionId: string }) =>
    (
      await svc.addLine(manager, {
        versionId: d.versionId,
        sectionId: d.sectionId,
        catalogItemId: cat.item.id,
        qty: "1",
        clientSuppliedMaterials: false,
      })
    ).lineId!;

  it("a paper recorded during the review is in the draft the review gives back", async () => {
    for (const how of ["rejected", "withdrawn"] as const) {
      const d = await draft();
      await svc.updateHeader(manager, {
        versionId: d.versionId,
        expectedRevision: await revision(d.versionId),
        supervisionPct: "15",
        superviseClientMaterials: true,
      });
      const before = await version(d.versionId);
      await svc.submitForReview(manager, d.versionId);
      await paper(d.estimateId, { lines: [goods(d.lineId, "10000")] });
      expect((await version(d.versionId)).clientMaterialsTotal.isZero()).toBe(true);
      if (how === "rejected") {
        const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: d.versionId, status: "PENDING" } });
        await decide(manager, { requestId: req.id, decision: "REJECTED", comment: "راجع الخامات" });
      } else await svc.returnToDraft(manager, { versionId: d.versionId, reason: "راجع الخامات" });
      const after = await version(d.versionId);
      expect(after.status).toBe("DRAFT");
      expect(after.clientMaterialsTotal.toFixed(2)).toBe("10000.00");
      expect(after.grandTotal.minus(before.grandTotal).toFixed(2)).toBe("1500.00");
    }
  });

  it("a paper moved or removed while no draft is open leaves nothing on its old line", async () => {
    const d = await draft();
    const [a, b, typed] = [d.lineId, await second(d), await second(d)];
    const { purchaseId } = await paper(d.estimateId, { lines: [goods(a, "3000")] });
    const gone = await paper(d.estimateId, { lines: [goods(a, "500")] });
    await buy.setClientMaterials(manager, { lineId: typed, amount: "70" });
    await send(d.versionId);
    await paper(d.estimateId, { id: purchaseId, lines: [goods(b, "3000")] });
    await buy.deletePurchase(manager, gone.purchaseId);
    const v2 = await svc.createNextVersion(manager, d.estimateId);
    const lines = await db.estimateLine.findMany({ where: { versionId: v2.versionId } });
    const of = (key: string) => lines.find((l) => l.lineKey === key)!.clientMaterialsCost.toFixed(2);
    expect([of(a), of(b), of(typed)]).toEqual(["0.00", "3000.00", "70.00"]);
    expect((await version(v2.versionId)).clientMaterialsTotal.toFixed(2)).toBe("3070.00");
    // the version the client has is as it was
    expect((await version(d.versionId)).clientMaterialsTotal.toFixed(2)).toBe("3570.00");
  });

  it("a paper outlives the line it was for, and its lines are those of the newest version", async () => {
    const d = await draft();
    const extra = await second(d);
    const { purchaseId } = await paper(d.estimateId, { lines: [goods(extra, "250")] });
    await svc.deleteLine(manager, extra);
    // correcting its number still works; its money is on no line now
    await paper(d.estimateId, { id: purchaseId, number: "77", lines: [goods(extra, "250")] });
    const list = await getPurchases(manager, { estimateId: d.estimateId, versionId: d.versionId });
    expect(list.papers[0]!.number).toBe("77");
    expect(list.totals.unassigned).toBe("250.00");
    expect(await code(paper(d.estimateId, { lines: [goods("مش موجود", "1")] }))).toBe("NOT_FOUND");

    // versions made before lines had keys: a paper opened from the old one is still for the new one's lines
    await send(d.versionId);
    const v2 = await svc.createNextVersion(manager, d.estimateId);
    await db.estimateLine.updateMany({ where: { versionId: v2.versionId }, data: { lineKey: null } });
    const now = await db.estimateLine.findFirstOrThrow({ where: { versionId: v2.versionId } });
    const seen = await getPurchases(manager, { estimateId: d.estimateId, versionId: d.versionId });
    expect(seen.lineOptions.map((o) => o.key)).toEqual([now.id]);
    await paper(d.estimateId, { lines: [goods(now.id, "40")] });
    expect((await line(now.id)).clientMaterialsCost.toFixed(2)).toBe("40.00");
  });

  it("the form sent twice records once; a paper somebody changed meanwhile is not saved over", async () => {
    const d = await draft();
    const [m1, m2] = [crypto.randomUUID(), crypto.randomUUID()];
    const send1 = () => paper(d.estimateId, { clientMutationId: m1, lines: [goods(d.lineId, "100")] });
    const [x, y] = await Promise.all([send1(), send1()]);
    expect(x.purchaseId).toBe(y.purchaseId);
    expect((await line(d.lineId)).clientMaterialsCost.toFixed(2)).toBe("100.00");
    const pay = () =>
      buy.addPurchasePayment(
        manager,
        paymentInput.parse({ purchaseId: x.purchaseId, clientMutationId: m2, date: todayCairo(), amount: "60" }),
      );
    expect((await pay()).paymentId).toBe((await pay()).paymentId);
    expect(await db.clientPurchasePayment.count({ where: { purchaseId: x.purchaseId } })).toBe(1);

    const opened = (await getPurchases(manager, { estimateId: d.estimateId, versionId: d.versionId })).papers[0]!;
    const edit = (extra: object) =>
      paper(d.estimateId, { id: x.purchaseId, seen: opened.seen, lines: [goods(d.lineId, "100")], ...extra });
    await edit({ netTotal: "90" });
    expect(await code(edit({ supplierName: "معرض آخر" }))).toBe("PURCHASE_CHANGED");
    const log = await db.auditLog.findFirstOrThrow({
      where: { action: "estimate.purchase.save", entityId: d.estimateId },
      orderBy: { at: "desc" },
    });
    expect(log.before).toMatchObject({ purchaseId: x.purchaseId, lines: [{ lineKey: d.lineId, net: "100" }] });
    expect(log.after).toMatchObject({ purchaseId: x.purchaseId, lines: [{ lineKey: d.lineId, net: "90" }] });
  });

  it("what one client bought never becomes another's", async () => {
    const d = await draft();
    const other = (await newClient()).id;
    const { purchaseId } = await paper(d.estimateId, { lines: [goods(d.lineId, "100")] });
    const move = async () =>
      code(
        svc.updateHeader(manager, {
          versionId: d.versionId,
          expectedRevision: await revision(d.versionId),
          clientId: other,
        }),
      );
    expect(await move()).toBe("ESTIMATE_HAS_PURCHASES");
    await buy.deletePurchase(manager, purchaseId);
    expect(await move()).toBe("OK");
  });

  // ───────────── from Excel ─────────────

  const importOf = (extra: object) => importInput.parse({ regionId: cat.region.id, title: "شقة من ملف", ...extra });
  const row = (over: Partial<ImportedLine>): ImportedLine => ({
    row: 5,
    section: "أعمال المباني",
    description: "بند",
    unitText: "م²",
    unitCode: "m2",
    qty: "10",
    rate: "100",
    note: null,
    clientMaterials: null,
    sheetTotal: null,
    ...over,
  });

  it("reads a sheet into a template: catalog items found, new ones made once, the total is the sheet's", async () => {
    const paint = `دهانات حوائط وأسقف ${cat.tag}`;
    const lines = [
      row({ description: cat.item.nameAr, rate: "500" }),
      row({ section: `نقاشة ${cat.tag}`, description: paint, qty: "271.5", rate: "95.5", note: "بخصم الفتحات" }),
      row({
        section: `نقاشة ${cat.tag}`,
        description: `معجون ${cat.tag}`,
        qty: "0",
        rate: "20",
        clientMaterials: "900",
      }),
    ];
    expect(await matchLines(manager, lines)).toEqual([true, false, false]);
    const input = importOf({ target: "TEMPLATE", addToCatalog: "1" });
    const r = await importEstimate(manager, input, lines, "شقة 1.xlsx");
    expect(r).toMatchObject({ lines: 3, matched: 1, created: 2, custom: 0 });
    const v = await version(r.versionId);
    expect(v.directCost.toFixed(2)).toBe("30928.25"); // 10 × 500 + 271.5 × 95.5
    expect(v.clientMaterialsTotal.isZero()).toBe(true); // a template is nobody's
    const [brick, wall] = await db.estimateLine.findMany({
      where: { versionId: r.versionId },
      orderBy: [{ section: { sortOrder: "asc" } }, { sortOrder: "asc" }],
      include: { components: true, section: true },
    });
    expect(brick!.components.length).toBeGreaterThan(0); // the item's materials came with it
    expect(brick!.overrideUnitPrice!.toString()).toBe("500");
    expect(wall).toMatchObject({ basis: "بخصم الفتحات", takeoffMeasure: "WALLS_AND_CEILING", overrideUnitPrice: null });
    const made = await db.catalogItem.findFirstOrThrow({ where: { nameAr: paint }, include: { category: true } });
    expect(made).toMatchObject({ pricingMode: "FIXED", takeoffMeasure: "WALLS_AND_CEILING" });
    expect(made.category.nameAr).toBe(`نقاشة ${cat.tag}`);

    // the same sheet again: every line is known now, and nothing is made twice
    const again = await importEstimate(manager, input, lines, "شقة 1.xlsx");
    expect(again).toMatchObject({ matched: 3, created: 0 });
    expect(await db.itemCategory.count({ where: { nameAr: `نقاشة ${cat.tag}` } })).toBe(1);

    // template → rooms → a priced estimate, with one line this apartment has none of
    const e = await svc.createEstimate(manager, {
      from: { kind: "template", templateId: r.estimateId },
      title: "شقة جديدة",
      regionId: cat.region.id,
      clientId: (await newClient()).id,
    });
    await takeoff(e.versionId, [room()]);
    const got = await db.estimateLine.findMany({ where: { versionId: e.versionId, catalogItemId: made.id } });
    expect(got[0]!.qty.toString()).toBe("52.2");
  });

  it("wording longer than an item's name stays whole: from the template, priced again, and in the client's file", async () => {
    const start = `توريد وتركيب بورسلين ${cat.tag} `.padEnd(210, "بمواصفات المهندس المشرف ");
    const [kitchen, bath] = [`${start}لزوم المطبخ`, `${start}لزوم الحمام`];
    const lines = [row({ description: kitchen }), row({ description: bath })];
    const file = await importEstimate(
      manager,
      importOf({ target: "TEMPLATE", addToCatalog: "1" }),
      lines,
      "شقة 2.xlsx",
    );
    expect(file).toMatchObject({ matched: 1, created: 1 }); // one item: their first 200 letters are the same
    const texts = async (versionId: string) =>
      (await db.estimateLine.findMany({ where: { versionId }, orderBy: { sortOrder: "asc" } })).map(
        (l) => l.descriptionSnapshotAr,
      );
    const e = await svc.createEstimate(manager, {
      from: { kind: "template", templateId: file.estimateId },
      title: "شقة بنص طويل",
      regionId: cat.region.id,
      clientId: (await newClient()).id,
    });
    expect(await texts(e.versionId)).toEqual([kitchen, bath]);
    await svc.refreshPrices(manager, { versionId: e.versionId });
    expect(await texts(e.versionId)).toEqual([kitchen, bath]);
    const pdf = await buildEstimatePdfData(db, e.versionId, "client-summary");
    expect(pdf.sections.flatMap((s) => s.lines.map((l) => l.description))).toEqual([kitchen, bath]);

    // the item called something else: its lines are called that once their prices are refreshed
    const item = await db.catalogItem.findFirstOrThrow({ where: { nameAr: kitchen.slice(0, 200) } });
    await db.catalogItem.update({
      where: { id: item.id },
      data: { nameAr: "بورسلين", descriptionAr: "بورسلين إسباني" },
    });
    await svc.refreshPrices(manager, { versionId: e.versionId });
    expect(await texts(e.versionId)).toEqual(["بورسلين إسباني", "بورسلين إسباني"]);
  });

  /** What the lines of an estimate made from a template cost, in order. */
  const pricesFrom = async (templateId: string) => {
    const e = await svc.createEstimate(manager, {
      from: { kind: "template", templateId },
      title: "شقة بأسعار القالب",
      regionId: cat.region.id,
      clientId: (await newClient()).id,
    });
    const lines = await db.estimateLine.findMany({
      where: { versionId: e.versionId },
      orderBy: [{ section: { sortOrder: "asc" } }, { sortOrder: "asc" }],
    });
    return { ...e, lines, prices: lines.map((l) => (l.overrideUnitPrice ?? l.computedUnitPrice).toString()) };
  };

  it("the same words at two prices in one sheet are two works: every estimate from it has both prices", async () => {
    const cleaning = `نظافة ونقل ردش بعد تنفيذ الأعمال ${cat.tag}`;
    const lines = [
      row({ section: `سيراميك ${cat.tag}`, description: cleaning, qty: "1", rate: "3000" }),
      row({ section: `جبسون بورد ${cat.tag}`, description: cleaning, qty: "1", rate: "5000" }),
      row({ section: `ألوميتال ${cat.tag}`, description: cleaning, qty: "1", rate: "5000" }),
    ];
    const input = importOf({ target: "TEMPLATE", addToCatalog: "1" });
    const r = await importEstimate(manager, input, lines, "شقة 3.xlsx");
    expect(r).toMatchObject({ created: 2, matched: 1, custom: 0 });
    const first = await pricesFrom(r.estimateId);
    expect(first.prices).toEqual(["3000", "5000", "5000"]);
    expect(first.lines.map((l) => l.overrideUnitPrice)).toEqual([null, null, null]);

    // read again, each line is the item of its section, and nothing is made twice
    expect(await matchLines(manager, lines)).toEqual([true, true, true]);
    const again = await importEstimate(manager, input, lines, "شقة 3.xlsx");
    expect(again).toMatchObject({ created: 0, matched: 3 });
    expect((await pricesFrom(again.estimateId)).prices).toEqual(["3000", "5000", "5000"]);

    // the price of one of the two works changes: the other one keeps its own
    await db.catalogItem.update({ where: { id: first.lines[0]!.catalogItemId! }, data: { fixedUnitPrice: "3500" } });
    expect((await pricesFrom(r.estimateId)).prices).toEqual(["3500", "5000", "5000"]);
  });

  it("the sheet's price goes on into the estimates of its template, until the item is given a new one", async () => {
    const item = await fixedItem(`بورسلين إسباني ${cat.tag}`, "1200");
    const lines = [row({ description: item.nameAr, rate: "1400" }), row({ description: cat.item.nameAr, rate: "500" })];
    const r = await importEstimate(manager, importOf({ target: "TEMPLATE" }), lines, "شقة 4.xlsx");
    expect(r).toMatchObject({ matched: 2, created: 0, custom: 0 });
    const e = await pricesFrom(r.estimateId);
    expect(e.prices).toEqual(["1400", "500"]);
    expect(e.lines[0]).toMatchObject({ overrideReason: "من ملف شقة 4.xlsx", overrideById: manager.userId });
    expect(e.lines[0]!.computedUnitPrice.toString()).toBe("1200"); // beside it, to compare

    // a template made of a template is the office's as well; one made of a client's estimate has no edited price
    const twin = await svc.saveAsTemplate(manager, { versionId: r.versionId, title: "قالب من قالب" });
    expect((await pricesFrom(twin.templateId)).prices).toEqual(["1400", "500"]);
    const saved = await svc.saveAsTemplate(manager, { versionId: e.versionId, title: "قالب من مقايسة" });
    const live = (await pricesFrom(saved.templateId)).prices;
    expect(live[0]).toBe("1200");
    expect(live[1]).not.toBe("500");

    await db.catalogItem.update({ where: { id: item.id }, data: { fixedUnitPrice: "1700" } });
    const later = await pricesFrom(r.estimateId);
    expect(later.prices).toEqual(["1700", "500"]);
    expect(later.lines[0]).toMatchObject({ overrideUnitPrice: null, overrideReason: null, overrideById: null });
    // asked for the prices of today, a template follows its items the same way
    expect(later.newPrices).toBe(1); // and the screen says so
    expect(await svc.refreshPrices(manager, { versionId: twin.versionId })).toMatchObject({ newPrices: 1 });
    expect((await version(twin.versionId)).directCost.toFixed(2)).toBe("22000.00"); // 10 × 1,700 + 10 × 500
    expect((await pricesFrom(twin.templateId)).prices).toEqual(["1700", "500"]);
    const said = await db.auditLog.findFirstOrThrow({
      where: { action: "estimate.prices.refresh", entityId: twin.versionId },
    });
    expect(JSON.stringify(said.after)).toContain('"unitPrice":"1400"');

    // a price typed on the template after that is newer than the catalog's: it stands, refreshed or not
    const first = await db.estimateLine.findFirstOrThrow({
      where: { versionId: r.versionId, catalogItemId: item.id },
    });
    await svc.overrideLinePrice(manager, { lineId: first.id, unitPrice: "1800", reason: "سعر المكتب" });
    expect((await pricesFrom(r.estimateId)).prices).toEqual(["1800", "500"]);
    expect(await svc.refreshPrices(manager, { versionId: r.versionId })).toMatchObject({ newPrices: 0 });
    expect(await pricesFrom(r.estimateId)).toMatchObject({ prices: ["1800", "500"], newPrices: 0 });

    // an archived item can't be priced again: the price on the template is still the one, and is said to be old
    await db.catalogItem.update({ where: { id: item.id }, data: { isActive: false } });
    expect(await pricesFrom(r.estimateId)).toMatchObject({ prices: ["1800", "500"], keptOldPrices: 1 });
  });

  it("an estimate for a client: lines not in the catalog keep the sheet's price, with its file as the reason", async () => {
    const client = await newClient();
    const lines = [
      row({
        description: `بند خاص ${cat.tag}`,
        rate: "1234.5678",
        qty: "3",
        note: "تفاصيل",
        clientMaterials: "2500.5",
      }),
      row({ description: `بند من غير سعر ${cat.tag}`, rate: null, qty: "2" }),
    ];
    const r = await importEstimate(
      manager,
      importOf({ target: "ESTIMATE", clientId: client.id, areaM2: "130", notesToClient: "1" }),
      lines,
      "أسعار.xlsx",
    );
    expect(r).toMatchObject({ custom: 2, created: 0 });
    const v = await version(r.versionId);
    expect(v.directCost.toFixed(2)).toBe("3703.70");
    expect(v.clientMaterialsTotal.toFixed(2)).toBe("2500.50");
    const rows = await db.estimateLine.findMany({ where: { versionId: r.versionId }, orderBy: { sortOrder: "asc" } });
    expect(rows[0]).toMatchObject({ overrideReason: "من ملف أسعار.xlsx", clientNote: "تفاصيل", basis: null });
    expect(rows[1]!.missingPrice).toBe(true);
    expect((await db.estimate.findUniqueOrThrow({ where: { id: r.estimateId } })).number).toMatch(/^EST-/);
    expect(await db.catalogItem.count({ where: { nameAr: `بند خاص ${cat.tag}` } })).toBe(0);

    const into = importOf({ target: "TEMPLATE" });
    expect(await code(importEstimate(accountant, into, lines, "x"))).toBe("FORBIDDEN");
    expect(await code(importEstimate(manager, into, [], "x"))).toBe("ESTIMATE_EMPTY");
    expect(await code(importEstimate(manager, into, [row({ unitCode: null })], "x"))).toBe("IMPORT_UNKNOWN_UNIT");
  });

  it("the Excel file: live formulas that add up, and a client copy that holds nothing internal", async () => {
    const d = await draft();
    await svc.setLineBasis(manager, { lineId: d.lineId, basis: "سر المكتب" });
    await svc.overrideLinePrice(manager, { lineId: d.lineId, unitPrice: "333.335", reason: "سبب داخلي" });
    await takeoff(d.versionId, [room()], [{ lineId: d.lineId, measure: "FLOOR_AREA" }]);
    await paper(d.estimateId, {
      note: "ملاحظة المكتب",
      lines: [{ descriptionAr: "بورسلين", qty: "3", unitPrice: "100", lineKey: d.lineId }],
    });
    await send(d.versionId);
    const v2 = await svc.createNextVersion(manager, d.estimateId);
    await takeoff(v2.versionId, [room({ width: "2.5" })]);

    const open = async (ctx: Ctx, layout: "client" | "internal") => {
      const f = await estimateWorkbook(ctx, v2.versionId, layout);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(new Uint8Array(f.buf).buffer as ArrayBuffer);
      return { wb, text: JSON.stringify(wb.worksheets.map((w) => w.getSheetValues())) };
    };
    const client = await open(manager, "client");
    expect(client.wb.worksheets.map((w) => w.name)).toEqual(["المقايسة", "الحصر", "مقارنة النسخ"]);
    // the register of papers is the office's: only its total reaches the client
    for (const secret of ["سر المكتب", "سبب داخلي", "الخامات", "المصنعية", "معرض السيراميك", "ملاحظة المكتب"])
      expect(client.text).not.toContain(secret);
    expect(client.text).toContain("ROUND(D");
    const v = await version(v2.versionId);
    // the last bold total is the estimate's own
    const totals: number[] = [];
    client.wb.getWorksheet("المقايسة")!.eachRow((r) => {
      const c = r.getCell(6).value as { formula?: string; result?: number } | null;
      if (c && typeof c === "object" && "formula" in c) totals.push(c.result!);
    });
    expect(totals).toContain(Number(v.grandTotal));
    expect(totals).toContain(Number(v.grandTotal.plus("300")));

    const internal = await open(manager, "internal");
    for (const own of ["سر المكتب", "معرض السيراميك", "ملاحظة المكتب"]) expect(internal.text).toContain(own);
    expect(await code(estimateWorkbook(accountant, v2.versionId, "internal"))).toBe("FORBIDDEN");
    expect(await code(estimateWorkbook(engineer, v2.versionId, "client"))).toBe("FORBIDDEN");

    // our own file is an estimate we can read back
    const f = await estimateWorkbook(manager, v2.versionId, "client");
    const sheets = await readWorkbook(new Uint8Array(f.buf).buffer as ArrayBuffer, "x.xlsx");
    const table = findTable(sheets[0]!.rows)!;
    const units = await db.unit.findMany({ select: { code: true, nameAr: true } });
    const back = parseEstimate(sheets[0]!.rows, table, units);
    expect(back.lines.map((l) => [l.qty, l.rate, l.clientMaterials, l.sheetTotal])).toEqual([
      ["10", "333.335", "300", null],
    ]);
  });
});
