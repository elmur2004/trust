/**
 * Supplier bills (docs/modules/05-projects-inventory.md "Purchasing"). finance.manage records and voids. A bill is
 * written once with its lines; each line names a posted receipt and what the bill charges for it. The receipt never
 * changes: the difference is a new project cost entry, and the store's value moves by the share still in the store
 * (`valuation.ts` replays the store with the billed price). The bill charges for the whole delivery; what the supplier
 * took back is on their credit note (`credit`), the same document over posted returns: a return already took its cost
 * off the site, so the note adds the difference between that and what the supplier credited.
 *
 * Lock order (the same as inventory's postInTx): the bill row, then the receipts sorted by id, then the stock
 * balances sorted by (store, material), then the projects (FOR SHARE) sorted by id.
 */
import "server-only";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, NotFound, Validation } from "@/lib/errors";
import { D, moneyDiff, nextStockValue, signedMoney, sum, ZERO, type Decimal } from "@/lib/money";
import { cairoTimeToUtc, asDbDate, todayCairo } from "@/lib/time";
import { billedNetOf, ledgerRows, lockBalance, shareProject, type LockedBalance } from "../core";
import { valueMove, type LedgerRow } from "../valuation";
import { attachScanInput, billInput, voidBillInput, type BillInput } from "./schema";

/** The paper's scan or photo: the recorder's own RECEIPT upload that belongs to nothing else yet. */
async function checkScan(tx: Tx, ctx: Ctx, assetId: string) {
  // the lock makes two records naming the same file take turns
  await tx.$queryRaw`SELECT "id" FROM "MediaAsset" WHERE "id" = ${assetId} FOR UPDATE`;
  const m = await tx.mediaAsset.findUnique({
    where: { id: assetId },
    select: { kind: true, uploadedById: true, projectId: true, clientId: true, siteVisitId: true },
  });
  const used =
    (await tx.purchaseInvoice.count({ where: { assetId, voidedAt: null } })) +
    (await tx.clientPayment.count({ where: { receiptAssetId: assetId } })) +
    (await tx.contractorPayment.count({ where: { receiptAssetId: assetId } }));
  if (!m || m.kind !== "RECEIPT" || m.uploadedById !== ctx.userId || m.projectId || m.clientId || m.siteVisitId || used)
    throw Validation("ملف الفاتورة مش صالح", [{ path: ["assetId"], message: "BILL_SCAN_INVALID" }]);
}

/** What a line stands on: a receipt, or a return to the supplier on a credit note. */
interface Receipt {
  id: string;
  storeId: string;
  materialId: string;
  projectId: string;
  qtyBase: Decimal;
  cost: Decimal;
}

/** Locks the named movements in id order (a reversal takes the same lock, so a receipt is billed or reversed). */
const lockMovements = async (tx: Tx, ids: string[]) => {
  for (const id of [...ids].sort())
    await tx.$queryRaw`SELECT "id" FROM "StockMovement" WHERE "id" = ${id} FOR NO KEY UPDATE`;
};

/** Balance rows in (storeId, materialId) order, one lock per pair; returns them by "store|material". */
async function lockBalances(tx: Tx, rows: { storeId: string; materialId: string }[]) {
  const keys = [...new Set(rows.map((r) => `${r.storeId}|${r.materialId}`))].sort();
  const out = new Map<string, LockedBalance>();
  for (const k of keys) {
    const [storeId, materialId] = k.split("|") as [string, string];
    out.set(k, await lockBalance(tx, storeId, materialId));
  }
  return out;
}

async function setValue(tx: Tx, r: { storeId: string; materialId: string }, balance: LockedBalance, value: Decimal) {
  if (value.eq(balance.value)) return;
  await tx.stockBalance.update({
    where: { storeId_materialId: { storeId: r.storeId, materialId: r.materialId } },
    data: { value },
  });
  balance.value = value;
}

/** The movements of every (store, material) of a bill, read under the balance locks, by "store|material". */
async function loadLedgers(tx: Tx, keys: Iterable<string>) {
  const out = new Map<string, LedgerRow[]>();
  for (const k of keys) {
    const [storeId, materialId] = k.split("|") as [string, string];
    out.set(k, await ledgerRows(tx, storeId, materialId));
  }
  return out;
}

async function receiptsOf(tx: Tx, supplierId: string, ids: string[], credit: boolean): Promise<Map<string, Receipt>> {
  const rows = await tx.stockMovement.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      type: true,
      status: true,
      clientSupplied: true,
      supplierId: true,
      storeId: true,
      materialId: true,
      qtyBase: true,
      totalCost: true,
      reversedBy: { select: { id: true } },
      billLines: { where: { voidedAt: null }, select: { id: true } },
      store: { select: { project: { select: { id: true, status: true } } } },
    },
  });
  const out = new Map<string, Receipt>();
  for (const id of ids) {
    const m = rows.find((x) => x.id === id);
    const project = m?.store.project;
    if (credit && (!m || !project || m.type !== "RETURN_TO_SUPPLIER" || m.status !== "POSTED"))
      throw Validation("السطر ده مش مرتجع للمورد", [{ message: "CREDIT_NOT_A_RETURN" }]);
    if (!m || !project || (!credit && m.type !== "RECEIPT") || m.status !== "POSTED" || m.clientSupplied)
      throw Validation("السطر ده مش استلام اتشرى على الشركة", [{ message: "BILL_NOT_A_RECEIPT" }]);
    if (m.supplierId !== supplierId)
      throw Validation(credit ? "المرتجع ده لمورد تاني" : "الاستلام ده من مورد تاني", [
        { message: "BILL_OTHER_SUPPLIER" },
      ]);
    if (m.reversedBy) throw Conflict("BILL_RECEIPT_REVERSED", credit ? "المرتجع ده اتعكس" : "الاستلام ده اتعكس");
    if (m.billLines.length)
      throw Conflict("BILL_RECEIPT_TAKEN", credit ? "المرتجع ده على إشعار خصم تاني" : "الاستلام ده على فاتورة تانية");
    if (project.status === "CANCELLED") throw Conflict("PROJECT_CLOSED", "المشروع ملغي");
    out.set(id, {
      id,
      storeId: m.storeId,
      materialId: m.materialId,
      projectId: project.id,
      qtyBase: D(m.qtyBase),
      cost: D(m.totalCost ?? "0"),
    });
  }
  return out;
}

export async function recordBill(ctx: Ctx, raw: BillInput) {
  assertCan(ctx, "finance.manage");
  const i = billInput.parse(raw);
  if (i.date > todayCairo()) throw Validation("تاريخ الفاتورة بعد النهارده", [{ message: "DATE_IN_FUTURE" }]);
  if (sum(i.lines.map((l) => l.amount)).gt(D(i.total)))
    throw Validation("مجموع السطور أكبر من إجمالي الفاتورة", [{ path: ["lines"], message: "BILL_OVER_TOTAL" }]);

  const replay = async () => {
    const b = await db.purchaseInvoice.findUnique({
      where: { clientMutationId: i.clientMutationId },
      select: { id: true, createdById: true, supplierId: true, total: true, credit: true },
    });
    if (!b) return null;
    if (
      b.createdById !== ctx.userId ||
      b.supplierId !== i.supplierId ||
      b.credit !== i.credit ||
      !D(b.total).eq(D(i.total))
    )
      throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم قبل كده");
    return { billId: b.id, replay: true };
  };
  const previous = await replay();
  if (previous) return previous;
  const numberTaken = () =>
    Conflict("BILL_NUMBER_USED", i.credit ? "المورد ده ليه إشعار خصم بنفس الرقم" : "المورد ده ليه فاتورة بنفس الرقم");

  return db
    .$transaction(async (tx) => {
      const supplier = await tx.supplier.findUnique({ where: { id: i.supplierId }, select: { id: true } });
      if (!supplier) throw NotFound("المورد");
      if (i.number) {
        const same = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "PurchaseInvoice" WHERE "supplierId" = ${i.supplierId} AND "credit" = ${i.credit} AND "voidedAt" IS NULL
            AND lower(btrim("number")) = lower(btrim(${i.number})) AND "clientMutationId" <> ${i.clientMutationId}`;
        if (same.length) throw numberTaken();
      }
      if (i.assetId) await checkScan(tx, ctx, i.assetId);
      const bill = await tx.purchaseInvoice.create({
        data: {
          supplierId: i.supplierId,
          credit: i.credit,
          number: i.number,
          date: asDbDate(i.date),
          total: D(i.total),
          note: i.note,
          assetId: i.assetId ?? null,
          clientMutationId: i.clientMutationId,
          createdById: ctx.userId,
        },
        select: { id: true },
      });

      const ids = i.lines.map((l) => l.movementId);
      await lockMovements(tx, ids);
      const receipts = await receiptsOf(tx, i.supplierId, ids, i.credit);
      const balances = await lockBalances(tx, [...receipts.values()]);
      const ledgers = await loadLedgers(tx, balances.keys());
      for (const projectId of [...new Set([...receipts.values()].map((r) => r.projectId))].sort())
        await shareProject(tx, projectId);

      // the cost lands on the day of the bill (Cairo)
      const occurredAt = cairoTimeToUtc(i.date, "12:00");
      for (const l of i.lines) {
        const r = receipts.get(l.movementId)!;
        const key = `${r.storeId}|${r.materialId}`;
        const balance = balances.get(key)!;
        const rows = ledgers.get(key)!;
        if (i.credit && billedNetOf(rows, { id: r.id, supplierId: i.supplierId }))
          throw Conflict(
            "CREDIT_ALREADY_NET",
            "المرتجع ده مخصوم من فاتورة متسجلة بالصافي؛ الغيها وسجلها بالكامل الأول",
          );
        const adjustment = i.credit ? moneyDiff(r.cost, l.amount) : moneyDiff(l.amount, r.cost);
        // after the locks, on the movements' clock: it says which goods had left when the bill arrived
        const createdAt = new Date();
        const line = { amount: D(l.amount), returnedQty: ZERO, day: i.date, at: createdAt };
        const billed = rows.map((x) => (x.id === r.id ? { ...x, bill: line } : x));
        const value = nextStockValue(balance.value, valueMove(rows, billed), balance.onHand);
        ledgers.set(key, billed);
        const { id: lineId } = await tx.purchaseInvoiceLine.create({
          data: {
            invoiceId: bill.id,
            credit: i.credit,
            movementId: r.id,
            amount: D(l.amount),
            costBefore: r.cost,
            adjustment,
            stockValueDelta: moneyDiff(value, balance.value),
            createdAt,
          },
          select: { id: true },
        });
        await setValue(tx, r, balance, value);
        if (!adjustment.isZero())
          await tx.projectCostEntry.create({
            data: {
              projectId: r.projectId,
              source: "PURCHASE_INVOICE",
              sourceId: lineId,
              amount: adjustment,
              occurredAt,
              note: i.number,
            },
          });
      }
      await audit(tx, {
        actorId: ctx.userId,
        action: "purchase.bill.record",
        entityType: "PurchaseInvoice",
        entityId: bill.id,
        after: {
          supplierId: i.supplierId,
          credit: i.credit,
          number: i.number,
          date: i.date,
          total: i.total,
          lines: i.lines,
        },
      });
      return { billId: bill.id, replay: false };
    })
    .catch(async (e: unknown) => {
      if ((e as { code?: string }).code !== "P2002") throw e;
      const again = await replay();
      if (again) return again;
      if (i.number) throw numberTaken();
      throw e;
    });
}

/**
 * Voids a bill with a reason: an opposite cost entry (dated today) for every line, the store is worth what it would
 * have been without the bill, and the receipts are free again.
 */
export async function voidBill(ctx: Ctx, raw: { billId: string; reason: string }) {
  assertCan(ctx, "finance.manage");
  const i = voidBillInput.parse(raw);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "PurchaseInvoice" WHERE "id" = ${i.billId} FOR UPDATE`;
    const bill = await tx.purchaseInvoice.findUnique({
      where: { id: i.billId },
      select: {
        voidedAt: true,
        lines: {
          orderBy: { id: "asc" },
          select: {
            id: true,
            movementId: true,
            movement: { select: { storeId: true, materialId: true } },
          },
        },
      },
    });
    if (!bill) throw NotFound("الفاتورة");
    if (bill.voidedAt) throw Conflict("BILL_VOIDED", "المستند ده اتلغى قبل كده");
    await lockMovements(
      tx,
      bill.lines.map((l) => l.movementId),
    );
    const balances = await lockBalances(
      tx,
      bill.lines.map((l) => l.movement),
    );
    const ledgers = await loadLedgers(tx, balances.keys());
    const now = new Date();
    // the bill first, then its lines: the database checks at commit that no live line is left
    await tx.purchaseInvoice.update({
      where: { id: i.billId },
      data: { voidedAt: now, voidReason: i.reason, voidedById: ctx.userId },
    });
    for (const l of bill.lines) {
      const m = l.movement;
      const key = `${m.storeId}|${m.materialId}`;
      const balance = balances.get(key)!;
      const rows = ledgers.get(key)!;
      const freed = rows.map((x) => (x.id === l.movementId ? { ...x, bill: null } : x));
      const value = nextStockValue(balance.value, valueMove(rows, freed), balance.onHand);
      ledgers.set(key, freed);
      await tx.purchaseInvoiceLine.update({
        where: { id: l.id },
        data: { voidedAt: now, voidValueDelta: moneyDiff(value, balance.value) },
      });
      await setValue(tx, m, balance, value);
      const original = await tx.projectCostEntry.findFirst({
        where: { source: "PURCHASE_INVOICE", sourceId: l.id, reversesEntryId: null },
        select: { id: true, amount: true, projectId: true },
      });
      if (original)
        await tx.projectCostEntry.create({
          data: {
            projectId: original.projectId,
            source: "PURCHASE_INVOICE",
            sourceId: l.id,
            amount: signedMoney(original.amount, -1),
            occurredAt: now,
            note: i.reason,
            reversesEntryId: original.id,
          },
        });
    }
    await audit(tx, {
      actorId: ctx.userId,
      action: "purchase.bill.void",
      entityType: "PurchaseInvoice",
      entityId: i.billId,
      after: { reason: i.reason },
    });
    return { ok: true };
  });
}

/** Adds the scan of the paper to a bill recorded without one, once. */
export async function attachScan(ctx: Ctx, raw: { billId: string; assetId: string }) {
  assertCan(ctx, "finance.manage");
  const i = attachScanInput.parse(raw);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "PurchaseInvoice" WHERE "id" = ${i.billId} FOR UPDATE`;
    const bill = await tx.purchaseInvoice.findUnique({
      where: { id: i.billId },
      select: { voidedAt: true, assetId: true },
    });
    if (!bill) throw NotFound("الفاتورة");
    if (bill.voidedAt) throw Conflict("BILL_VOIDED", "المستند ده اتلغى");
    if (bill.assetId) throw Conflict("BILL_HAS_SCAN", "المستند ده ليه صورة بالفعل");
    await checkScan(tx, ctx, i.assetId);
    await tx.purchaseInvoice.update({ where: { id: i.billId }, data: { assetId: i.assetId } });
    await audit(tx, {
      actorId: ctx.userId,
      action: "purchase.bill.scan",
      entityType: "PurchaseInvoice",
      entityId: i.billId,
      after: { assetId: i.assetId },
    });
    return { ok: true };
  });
}
