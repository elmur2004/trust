/**
 * Supplier bills (docs/modules/05-projects-inventory.md "Purchasing"): the whole life of a bill against a real
 * Postgres, one rule per test. setup.int.ts reconciles the ledgers after the file.
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { todayCairo, addDays } from "@/lib/time";
import * as contractors from "@/modules/projects/contractors";
import * as projects from "@/modules/projects/service";
import { buildAcceptedVersion } from "@/test/fixtures/projects";
import { buildUser } from "@/test/fixtures/users";
import * as stock from "../../service";
import { decide } from "@/modules/approvals/service";
import { describeRecords } from "@/modules/audit/records";
import { movementHistory } from "../../repo";
import {
  billDetail,
  billFilterOptions,
  contractorPayments,
  paymentFilterOptions,
  listBills,
  supplierReceipts,
  unbilledReceipts,
  uncreditedReturns,
} from "../repo";
import { attachScan, recordBill, voidBill } from "../service";

const problem = async (p: Promise<unknown>) => {
  try {
    await p;
    return { status: 200, code: "OK", field: undefined as string | undefined, message: "" };
  } catch (e) {
    const x = toProblem(e);
    const details = x.body.details as { message?: string }[] | undefined;
    return {
      status: x.status,
      code: x.body.code,
      field: Array.isArray(details) ? details[0]?.message : undefined,
      message: x.body.messageAr,
    };
  }
};

describe("supplier bills (real Postgres)", () => {
  let owner: Ctx;
  let manager: Ctx;
  let accountant: Ctx;
  let engineer: Ctx;
  let contractorId: string;
  let cat: Awaited<ReturnType<typeof buildAcceptedVersion>>["cat"];
  let pcs: string;

  const newSupplier = async () => (await db.supplier.create({ data: { name: `مورد ${randomUUID().slice(0, 5)}` } })).id;
  /** A site of its own for every test, so balances and costs never mix. */
  const site = async () => {
    const f = await buildAcceptedVersion(db, manager, { qty: "1000" });
    const p = await projects.createProject(manager, { fromVersionId: f.versionId, lat: "30.1", lng: "31.6" });
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    await projects.addMember(manager, { projectId: p.projectId, userId: eng.id, role: "SITE_ENGINEER" });
    await projects.setProjectStatus(manager, { projectId: p.projectId, to: "ACTIVE" });
    return { projectId: p.projectId, brick: f.cat.materials.brick.id, pcs: f.cat.units.pcs!, engineerId: eng.id };
  };
  type Site = Awaited<ReturnType<typeof site>>;
  const receive = async (s: Site, supplierId: string, qty: string, unitCost: string | null) =>
    (
      await stock.postMovement(manager, {
        projectId: s.projectId,
        type: "RECEIPT",
        materialId: s.brick,
        unitId: s.pcs,
        qty,
        unitCost,
        supplierId,
        noPhotoReason: "اختبار",
      })
    ).movementId;
  const issue = (s: Site, qty: string) =>
    stock.postMovement(manager, {
      projectId: s.projectId,
      type: "ISSUE",
      materialId: s.brick,
      unitId: s.pcs,
      qty,
      contractorId,
    });
  const bill = (
    supplierId: string,
    total: string,
    lines: { movementId: string; amount: string }[],
    extra: Partial<Parameters<typeof recordBill>[1]> = {},
  ) =>
    recordBill(accountant, {
      supplierId,
      date: todayCairo(),
      total,
      lines,
      clientMutationId: randomUUID(),
      ...extra,
    });
  const value = async (s: Site) => {
    const store = await db.store.findFirstOrThrow({ where: { projectId: s.projectId } });
    const b = await db.stockBalance.findUniqueOrThrow({
      where: { storeId_materialId: { storeId: store.id, materialId: s.brick } },
    });
    return b.value.toFixed(2);
  };
  const cost = async (s: Site) =>
    (
      await db.projectCostEntry.aggregate({ where: { projectId: s.projectId }, _sum: { amount: true } })
    )._sum.amount?.toFixed(2) ?? "0.00";

  beforeAll(async () => {
    owner = { userId: (await buildUser(db, { role: "OWNER" })).id, role: "OWNER" };
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    accountant = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    engineer = { userId: eng.id, role: "SITE_ENGINEER", projectIds: [] };
    contractorId = (await db.contractor.create({ data: { name: `مقاول ${randomUUID()}`, trades: ["مباني"] } })).id;
    const f = await buildAcceptedVersion(db, manager);
    cat = f.cat;
    pcs = cat.units.pcs!;
  });

  it("a cheaper bill lowers the project's cost and the store's value; the receipt never changes", async () => {
    const [s, sup] = [await site(), await newSupplier()];
    const r = await receive(s, sup, "10", "100");
    const { billId } = await bill(sup, "900", [{ movementId: r, amount: "900" }], { number: "A-1" });
    expect(await value(s)).toBe("900.00");
    expect(await cost(s)).toBe("900.00");
    const m = await db.stockMovement.findUniqueOrThrow({ where: { id: r } });
    expect(m.totalCost!.toFixed(2)).toBe("1000.00");
    const entry = await db.projectCostEntry.findFirstOrThrow({
      where: { projectId: s.projectId, source: "PURCHASE_INVOICE" },
    });
    expect(entry.amount.toFixed(2)).toBe("-100.00");
    expect(await db.auditLog.count({ where: { action: "purchase.bill.record", entityId: billId } })).toBe(1);
  });

  it("a dearer bill raises them, dated by the bill's day in Cairo, and may leave a remainder", async () => {
    const [s, sup] = [await site(), await newSupplier()];
    const r = await receive(s, sup, "10", "100");
    const date = addDays(todayCairo(), -10);
    const { billId } = await bill(sup, "1500", [{ movementId: r, amount: "1200" }], { date });
    expect(await value(s)).toBe("1200.00");
    expect(await cost(s)).toBe("1200.00");
    const entry = await db.projectCostEntry.findFirstOrThrow({
      where: { projectId: s.projectId, source: "PURCHASE_INVOICE" },
    });
    expect(entry.occurredAt.toISOString().slice(0, 10)).toBe(date);
    const d = await billDetail(accountant, billId);
    expect(d).toMatchObject({ total: "1500.00", distributed: "1200.00", remaining: "300.00" });
    expect(d.effects).toEqual([expect.objectContaining({ projectId: s.projectId, amount: "200.00" })]);
  });

  it("a receipt that had no cost gets it from the bill; a line equal to the cost adds nothing", async () => {
    const [s, sup] = [await site(), await newSupplier()];
    const free = await receive(s, sup, "4", "0");
    const same = await receive(s, sup, "6", "10");
    await bill(sup, "500", [
      { movementId: free, amount: "440" },
      { movementId: same, amount: "60" },
    ]);
    expect(await value(s)).toBe("500.00");
    expect(await cost(s)).toBe("500.00");
    expect(await db.projectCostEntry.count({ where: { projectId: s.projectId, source: "PURCHASE_INVOICE" } })).toBe(1);
  });

  it("only the share still in the store changes its value, nothing when it is all gone", async () => {
    const [half, gone, sup] = [await site(), await site(), await newSupplier()];
    const a = await receive(half, sup, "10", "100");
    await issue(half, "4");
    await bill(sup, "1200", [{ movementId: a, amount: "1200" }]);
    expect(await value(half)).toBe("720.00"); // 600 + 200 × 6/10
    expect(await cost(half)).toBe("1200.00"); // the site pays the whole difference
    const b = await receive(gone, sup, "10", "100");
    await issue(gone, "10");
    await bill(sup, "1300", [{ movementId: b, amount: "1300" }]);
    expect(await value(gone)).toBe("0.00");
    expect(await cost(gone)).toBe("1300.00");
  });

  it("never takes the store's value below zero", async () => {
    const [s, sup] = [await site(), await newSupplier()];
    await receive(s, sup, "90", "0");
    const dear = await receive(s, sup, "10", "100"); // the newest, so the shelf holds it; 100 worth 1000
    await issue(s, "80"); // on hand 20 worth 200
    await bill(sup, "1", [{ movementId: dear, amount: "0" }]); // the dear receipt's whole share is 1000
    expect(await value(s)).toBe("0.00");
    expect(await cost(s)).toBe("0.00");
  });

  it("two bills racing for one receipt: exactly one is recorded", async () => {
    const [s, sup] = [await site(), await newSupplier()];
    const r = await receive(s, sup, "10", "100");
    const results = await Promise.all([
      problem(bill(sup, "1100", [{ movementId: r, amount: "1100" }])),
      problem(bill(sup, "1200", [{ movementId: r, amount: "1200" }])),
    ]);
    expect(results.map((x) => x.status).sort()).toEqual([200, 409]);
    expect(await db.purchaseInvoiceLine.count({ where: { movementId: r } })).toBe(1);
    expect(await db.purchaseInvoice.count({ where: { supplierId: sup } })).toBe(1);
  });

  it("a double click records the bill once", async () => {
    const [s, sup] = [await site(), await newSupplier()];
    const r = await receive(s, sup, "10", "100");
    const clientMutationId = randomUUID();
    const once = () => bill(sup, "1100", [{ movementId: r, amount: "1100" }], { clientMutationId, number: "7" });
    const [a, b] = await Promise.all([once(), once()]);
    expect(a.billId).toBe(b.billId);
    expect((await once()).replay).toBe(true);
    expect(await cost(s)).toBe("1100.00");
  });

  it("refuses a second live bill with the number, lines above the total, a future date and foreign receipts", async () => {
    const [s, sup, other] = [await site(), await newSupplier(), await newSupplier()];
    const r = await receive(s, sup, "10", "100");
    await bill(sup, "100", [], { number: "INV 5" });
    expect((await problem(bill(sup, "100", [], { number: "inv 5" }))).code).toBe("BILL_NUMBER_USED");
    expect((await problem(bill(sup, "100", [{ movementId: r, amount: "101" }]))).field).toBe("BILL_OVER_TOTAL");
    expect((await problem(bill(sup, "1", [], { date: addDays(todayCairo(), 1) }))).field).toBe("DATE_IN_FUTURE");
    expect((await problem(bill(other, "1000", [{ movementId: r, amount: "1000" }]))).field).toBe("BILL_OTHER_SUPPLIER");
    const gift = (
      await stock.postMovement(manager, {
        projectId: s.projectId,
        type: "RECEIPT",
        materialId: s.brick,
        unitId: s.pcs,
        qty: "1",
        clientSupplied: true,
        noPhotoReason: "اختبار",
      })
    ).movementId;
    expect((await problem(bill(sup, "1", [{ movementId: gift, amount: "1" }]))).field).toBe("BILL_NOT_A_RECEIPT");
  });

  it("finance.manage records and voids, finance.view reads, field roles see nothing", async () => {
    const sup = await newSupplier();
    const input = { supplierId: sup, date: todayCairo(), total: "10", lines: [], clientMutationId: randomUUID() };
    expect((await problem(recordBill(manager, input))).status).toBe(403);
    expect((await problem(recordBill(engineer, input))).status).toBe(403);
    const { billId } = await recordBill(owner, input);
    expect((await problem(voidBill(manager, { billId, reason: "غلطة" }))).status).toBe(403);
    expect((await listBills(manager, { supplierId: sup })).rows).toHaveLength(1);
    expect((await problem(listBills(engineer, {}))).status).toBe(403);
    expect((await problem(unbilledReceipts(engineer, {}))).status).toBe(403);
    expect((await problem(billDetail(engineer, billId))).status).toBe(403);
    expect((await problem(contractorPayments(engineer, {}))).status).toBe(403);
  });

  it("void puts the cost and the value back, takes only what is still on the shelf, and frees the receipt", async () => {
    const [s, sup] = [await site(), await newSupplier()];
    const r = await receive(s, sup, "10", "100");
    const { billId } = await bill(sup, "1200", [{ movementId: r, amount: "1200" }], { number: "9" });
    await issue(s, "5"); // 5 left worth 600
    expect((await problem(voidBill(accountant, { billId, reason: " " }))).status).toBe(422);
    await voidBill(accountant, { billId, reason: "فاتورة مكررة" });
    expect(await value(s)).toBe("500.00"); // as if the bill had never been
    expect(await cost(s)).toBe("1000.00");
    const entries = await db.projectCostEntry.findMany({
      where: { projectId: s.projectId, source: "PURCHASE_INVOICE" },
      orderBy: { createdAt: "asc" },
    });
    expect(entries.map((e) => e.amount.toFixed(2))).toEqual(["200.00", "-200.00"]);
    expect(entries[1]!.reversesEntryId).toBe(entries[0]!.id);
    expect((await problem(voidBill(accountant, { billId, reason: "تاني" }))).code).toBe("BILL_VOIDED");
    // the number and the receipt are free again
    await bill(sup, "1100", [{ movementId: r, amount: "1100" }], { number: "9" });
    expect(await cost(s)).toBe("1100.00");
  });

  it("a billed receipt is not reversed until its bill is void, and the refusal names the bill", async () => {
    const [s, sup] = [await site(), await newSupplier()];
    const r = await receive(s, sup, "10", "100");
    const { billId } = await bill(sup, "1200", [{ movementId: r, amount: "1200" }], { number: "B-77" });
    const reverse = () => stock.reverseMovement(manager, { movementId: r, reason: "اتسجل مرتين" });
    const refused = await problem(reverse());
    expect(refused).toMatchObject({ status: 409, code: "RECEIPT_BILLED" });
    expect(refused.message).toContain("B-77");
    await voidBill(accountant, { billId, reason: "غلط" });
    await reverse();
    expect(await cost(s)).toBe("0.00");
    expect(await value(s)).toBe("0.00");
    expect((await problem(bill(sup, "1000", [{ movementId: r, amount: "1000" }]))).code).toBe("BILL_RECEIPT_REVERSED");
  });

  it("a bill arrives after the handover or the closing and still corrects the cost", async () => {
    const [s, sup] = [await site(), await newSupplier()];
    const r = await receive(s, sup, "10", "100");
    const later = await receive(s, sup, "1", "100");
    await issue(s, "11");
    await projects.setProjectStatus(manager, { projectId: s.projectId, to: "HANDED_OVER" });
    await bill(sup, "1100", [{ movementId: r, amount: "1100" }]);
    await projects.setProjectStatus(manager, { projectId: s.projectId, to: "CLOSED" });
    await bill(sup, "90", [{ movementId: later, amount: "90" }]);
    expect(await cost(s)).toBe("1190.00");
    expect(await value(s)).toBe("0.00");
  });

  it("adds the scan once, later, from the recorder's own upload", async () => {
    const sup = await newSupplier();
    const file = async (uploadedById: string) =>
      (
        await db.mediaAsset.create({
          data: {
            kind: "RECEIPT",
            storageKey: `t/${randomUUID()}`,
            mime: "image/webp",
            sizeBytes: 10,
            uploadedById,
          },
        })
      ).id;
    const { billId } = await bill(sup, "10", []);
    const theirs = await file(owner.userId);
    expect((await problem(attachScan(accountant, { billId, assetId: theirs }))).field).toBe("BILL_SCAN_INVALID");
    const mine = await file(accountant.userId);
    await attachScan(accountant, { billId, assetId: mine });
    expect((await billDetail(accountant, billId)).assetId).toBe(mine);
    const next = await file(accountant.userId);
    expect((await problem(attachScan(accountant, { billId, assetId: next }))).code).toBe("BILL_HAS_SCAN");
    expect((await problem(bill(sup, "10", [], { assetId: mine }))).field).toBe("BILL_SCAN_INVALID");
  });

  it("lists every site's contractor payments by month, contractor and site, without the void ones in the total", async () => {
    const [s, t] = [await site(), await site()];
    const who = (await db.contractor.create({ data: { name: `مقاول ${randomUUID()}`, trades: ["مباني"] } })).id;
    for (const p of [s, t])
      await contractors.assignContractor(manager, {
        projectId: p.projectId,
        contractorId: who,
        trade: "مباني",
        basis: "LUMPSUM",
        agreedTotal: "5000",
      });
    const pay = (p: Site, amount: string) =>
      contractors.recordContractorPayment(accountant, {
        projectId: p.projectId,
        contractorId: who,
        amount,
        method: "CASH",
        paidAt: todayCairo(),
      });
    await pay(s, "100");
    const wrong = await pay(s, "40");
    await pay(t, "25.50");
    await contractors.voidContractorPayment(accountant, { paymentId: wrong.paymentId, reason: "مكررة" });
    const month = todayCairo().slice(0, 7);
    const all = await contractorPayments(accountant, { contractorId: who, month });
    expect(all).toMatchObject({ total: 3, sum: "125.50" });
    expect((await contractorPayments(accountant, { contractorId: who, projectId: t.projectId })).sum).toBe("25.50");
    expect((await contractorPayments(accountant, { contractorId: who, month: "2001-01" })).total).toBe(0);
  });

  it("lists bills and receipts without a bill by supplier, month and site; the store history shows the bill", async () => {
    const [s, t, sup] = [await site(), await site(), await newSupplier()];
    const a = await receive(s, sup, "10", "100");
    const b = await receive(t, sup, "5", "20");
    await receive(t, sup, "5", "20");
    const month = todayCairo().slice(0, 7);
    expect((await unbilledReceipts(accountant, { supplierId: sup })).total).toBe(3);
    expect((await unbilledReceipts(accountant, { supplierId: sup, projectId: t.projectId })).total).toBe(2);
    expect((await unbilledReceipts(accountant, { supplierId: sup, month: "2001-01" })).total).toBe(0);
    const { billId } = await bill(
      sup,
      "1300",
      [
        { movementId: a, amount: "1100" },
        { movementId: b, amount: "100" },
      ],
      { number: "H-1" },
    );
    expect((await unbilledReceipts(accountant, { supplierId: sup })).total).toBe(1);
    const list = await listBills(accountant, { supplierId: sup, projectId: t.projectId, month });
    expect(list.rows).toEqual([
      expect.objectContaining({ id: billId, number: "H-1", total: "1300.00", distributed: "1200.00" }),
    ]);
    expect(list.rows[0]!.sites).toHaveLength(2);
    expect((await listBills(accountant, { supplierId: sup, month: "2001-01" })).rows).toHaveLength(0);
    const options = await billFilterOptions(accountant);
    expect(options.suppliers.map((x) => x.id)).toContain(sup);
    expect(options.sites.map((x) => x.id)).toContain(t.projectId);
    expect(options.months).toContain(month);
    expect((await paymentFilterOptions(accountant)).months).toContain(month);
    const history = await movementHistory(manager, s.projectId);
    expect(history.rows.find((x) => x.id === a)!.bill).toEqual({
      id: billId,
      credit: false,
      number: "H-1",
      cost: "1100.00",
    });
    const eng: Ctx = { userId: s.engineerId, role: "SITE_ENGINEER", projectIds: [s.projectId] };
    const theirs = await movementHistory(eng, s.projectId);
    expect(theirs.rows.find((x) => x.id === a)!.bill).toBeNull();
  });

  const move = (s: Site, type: "RETURN_FROM_WORKER" | "ISSUE", qty: string) =>
    stock.postMovement(manager, {
      projectId: s.projectId,
      type,
      materialId: s.brick,
      unitId: s.pcs,
      qty,
      contractorId,
    });

  /** A material outside the estimate received on site: no price anywhere, the normal field receipt. */
  const unpriced = async (supplierId: string, qty: string) => {
    const s = await site();
    const m = await db.material.create({ data: { nameAr: `صنف ${randomUUID().slice(0, 6)}`, baseUnitId: s.pcs } });
    const off = { ...s, brick: m.id };
    const r = await stock.postMovement(manager, {
      projectId: off.projectId,
      type: "RECEIPT",
      materialId: m.id,
      unitId: off.pcs,
      qty,
      supplierId,
      varianceReason: "مش في المقايسة",
      noPhotoReason: "اختبار",
    });
    const v = await db.varianceRequest.findUniqueOrThrow({ where: { movementId: r.movementId } });
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: v.id } });
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
    return { s: off, r: r.movementId };
  };

  it("goods that come back after the bill are worth the billed price, and a transfer carries it", async () => {
    const sup = await newSupplier();
    const { s: a, r } = await unpriced(sup, "10");
    const b = await site();
    await issue(a, "10");
    await bill(sup, "1000", [{ movementId: r, amount: "1000" }]);
    const back = await move(a, "RETURN_FROM_WORKER", "5");
    const worth = async (id: string) =>
      (await db.stockMovement.findUniqueOrThrow({ where: { id } })).totalCost!.toFixed(2);
    expect(await worth(back.movementId)).toBe("500.00");
    const t = await stock.createTransfer(manager, {
      fromProjectId: a.projectId,
      toProjectId: b.projectId,
      materialId: a.brick,
      qty: "5",
      unitId: a.pcs,
    });
    expect(await worth(t.transferOutId)).toBe("500.00");
    expect(await cost(a)).toBe("500.00");
  });

  it("voiding after goods came back takes their value away, and recording the bill again restores it", async () => {
    const sup = await newSupplier();
    const { s, r } = await unpriced(sup, "10");
    await issue(s, "10");
    const first = await bill(sup, "1000", [{ movementId: r, amount: "1000" }]);
    await move(s, "RETURN_FROM_WORKER", "5");
    expect(await value(s)).toBe("500.00");
    await voidBill(accountant, { billId: first.billId, reason: "رقم غلط" });
    expect(await value(s)).toBe("0.00");
    await bill(sup, "1000", [{ movementId: r, amount: "1000" }]);
    expect(await value(s)).toBe("500.00");
    await move(s, "RETURN_FROM_WORKER", "5");
    expect(await value(s)).toBe("1000.00");
  });

  it("two bills on two deliveries move the shelf once, at the moving average", async () => {
    const [s, sup] = [await site(), await newSupplier()];
    const r1 = await receive(s, sup, "10", "100");
    const r2 = await receive(s, sup, "10", "100");
    await issue(s, "10");
    const before = Number(await value(s));
    const one = await bill(sup, "1200", [{ movementId: r1, amount: "1200" }]);
    await bill(sup, "1200", [{ movementId: r2, amount: "1200" }]);
    expect(Number(await value(s)) - before).toBe(200);
    await voidBill(accountant, { billId: one.billId, reason: "فاتورة غلط" });
    // half of each delivery is on the shelf: the bill that is left puts half of its 200 there
    expect(Number(await value(s)) - before).toBe(100);
  });

  it("a delivery all used before the next one arrived puts nothing on the shelf", async () => {
    const [s, sup] = [await site(), await newSupplier()];
    const r1 = await receive(s, sup, "10", "100");
    await issue(s, "10");
    await receive(s, sup, "10", "100");
    await bill(sup, "1200", [{ movementId: r1, amount: "1200" }]);
    expect(await value(s)).toBe("1000.00");
  });

  const giveBack = (s: Site, supplierId: string, qty: string) =>
    stock.postMovement(manager, {
      projectId: s.projectId,
      type: "RETURN_TO_SUPPLIER",
      materialId: s.brick,
      unitId: s.pcs,
      qty,
      supplierId,
      reason: "مكسور",
    });

  const credit = (supplierId: string, total: string, lines: { movementId: string; amount: string }[], extra = {}) =>
    bill(supplierId, total, lines, { credit: true, ...extra });

  it("the bill charges for the whole delivery and the credit note takes off what went back", async () => {
    const [s, sup] = [await site(), await newSupplier()];
    const r = await receive(s, sup, "10", "100");
    const back = (await giveBack(s, sup, "2")).movementId; // left at 200
    expect((await supplierReceipts(accountant, sup))[0]!.takenBack).toEqual([
      { day: todayCairo(), qty: "2.000", cost: "200.00" },
    ]);
    expect((await uncreditedReturns(accountant, { supplierId: sup })).rows).toMatchObject([
      { id: back, qty: "2.000", cost: "200.00" },
    ]);
    // the paper says 1200 for all ten
    await bill(sup, "1200", [{ movementId: r, amount: "1200" }], { number: "55" });
    expect([await cost(s), await value(s)]).toEqual(["1000.00", "960.00"]);
    // and the note gives back 240 for two; it may carry the bill's own number
    const { billId } = await credit(sup, "240", [{ movementId: back, amount: "240" }], { number: "55" });
    expect([await cost(s), await value(s)]).toEqual(["960.00", "960.00"]);
    const d = await billDetail(accountant, billId);
    expect(d).toMatchObject({ credit: true, total: "240.00", remaining: "0.00" });
    expect(d.lines[0]).toMatchObject({ costBefore: "200.00", amount: "240.00", adjustment: "-40.00" });
    expect((await uncreditedReturns(accountant, { supplierId: sup })).total).toBe(0);
    const list = await listBills(accountant, { supplierId: sup });
    expect(list.rows.map((x) => [x.credit, x.total]).sort()).toEqual([
      [false, "1200.00"],
      [true, "240.00"],
    ]);
  });

  it("the order of the bill and the credit note does not matter, and voiding the note leaves no trace", async () => {
    const [s, sup] = [await site(), await newSupplier()];
    const r = await receive(s, sup, "10", "100");
    const back = (await giveBack(s, sup, "2")).movementId;
    const note = await credit(sup, "180", [{ movementId: back, amount: "180" }]); // credited less than it left at
    expect([await cost(s), await value(s)]).toEqual(["820.00", "820.00"]);
    await bill(sup, "1200", [{ movementId: r, amount: "1200" }]);
    expect([await cost(s), await value(s)]).toEqual(["1020.00", "1020.00"]);
    await voidBill(accountant, { billId: note.billId, reason: "رقم غلط" });
    expect([await cost(s), await value(s)]).toEqual(["1000.00", "960.00"]);
    await credit(sup, "180", [{ movementId: back, amount: "180" }]);
    expect([await cost(s), await value(s)]).toEqual(["1020.00", "1020.00"]);
  });

  it("a return on a credit note is not reversed until the note is void", async () => {
    const [s, sup] = [await site(), await newSupplier()];
    await receive(s, sup, "10", "100");
    const back = (await giveBack(s, sup, "2")).movementId;
    const { billId } = await credit(sup, "200", [{ movementId: back, amount: "200" }], { number: "C-9" });
    const undo = () => stock.reverseMovement(manager, { movementId: back, reason: "مارجعش" });
    const refused = await problem(undo());
    expect(refused.code).toBe("RETURN_CREDITED");
    expect(refused.message).toContain("C-9");
    await voidBill(accountant, { billId, reason: "المرتجع غلط" });
    await undo();
    expect([await cost(s), await value(s)]).toEqual(["1000.00", "1000.00"]);
  });

  it("a bill takes receipts and a credit note takes returns, each once and from its supplier", async () => {
    const [s, sup, other] = [await site(), await newSupplier(), await newSupplier()];
    const r = await receive(s, sup, "10", "100");
    const back = (await giveBack(s, sup, "2")).movementId;
    expect((await problem(bill(sup, "200", [{ movementId: back, amount: "200" }]))).field).toBe("BILL_NOT_A_RECEIPT");
    expect((await problem(credit(sup, "1000", [{ movementId: r, amount: "1000" }]))).field).toBe("CREDIT_NOT_A_RETURN");
    expect((await problem(credit(other, "200", [{ movementId: back, amount: "200" }]))).field).toBe(
      "BILL_OTHER_SUPPLIER",
    );
    await credit(sup, "200", [{ movementId: back, amount: "200" }]);
    expect((await problem(credit(sup, "200", [{ movementId: back, amount: "200" }]))).code).toBe("BILL_RECEIPT_TAKEN");
  });

  it("nobody without finance.manage records a credit note, and field roles do not see the returns waiting", async () => {
    const input = { supplierId: await newSupplier(), date: todayCairo(), total: "10", lines: [], credit: true };
    expect((await problem(recordBill(manager, { ...input, clientMutationId: randomUUID() }))).status).toBe(403);
    expect((await problem(uncreditedReturns(engineer, {}))).status).toBe(403);
  });

  it("a bill typed wrong and voided after goods left leaves nothing in them", async () => {
    const [s, sup] = [await site(), await newSupplier()];
    const r = await receive(s, sup, "10", "100");
    const wrong = await bill(sup, "10000", [{ movementId: r, amount: "10000" }]);
    await issue(s, "5");
    await voidBill(accountant, { billId: wrong.billId, reason: "صفر زيادة" });
    expect([await cost(s), await value(s)]).toEqual(["1000.00", "500.00"]);
    await bill(sup, "1200", [{ movementId: r, amount: "1200" }]);
    await move(s, "RETURN_FROM_WORKER", "5");
    expect([await cost(s), await value(s)]).toEqual(["1200.00", "1200.00"]);
  });

  it("an issue taken back after the bill returns at the billed price", async () => {
    const sup = await newSupplier();
    const { s, r } = await unpriced(sup, "10");
    const wrong = await issue(s, "10");
    await bill(sup, "1000", [{ movementId: r, amount: "1000" }]);
    expect(await value(s)).toBe("0.00");
    await stock.reverseMovement(manager, { movementId: wrong.movementId, reason: "غلط" });
    expect(await value(s)).toBe("1000.00");
  });

  it("the audit log names a bill by its supplier and number and links to it", async () => {
    const [s, sup] = [await site(), await newSupplier()];
    const r = await receive(s, sup, "1", "100");
    const { billId } = await bill(sup, "100", [{ movementId: r, amount: "100" }], { number: "AU-7" });
    const { name } = await db.supplier.findUniqueOrThrow({ where: { id: sup } });
    const records = await describeRecords([{ entityType: "PurchaseInvoice", entityId: billId }]);
    expect(records.get(`PurchaseInvoice:${billId}`)).toEqual({
      label: `${name} — AU-7`,
      href: `/finance/bills/${billId}`,
    });
  });
});
