/**
 * In-transaction stock primitives shared by `service.ts` and the approval handlers in `approval.ts` (which must
 * not import approvals/service). Nothing here checks permissions — callers do.
 *
 * Lock order (docs/plans/phase-4.md): referenced movements (TRANSFER_OUT before TRANSFER_IN, original before its
 * reversal) → StockBalance rows sorted by (storeId, materialId) → StockPlan rows sorted by materialId → Project
 * (FOR SHARE) → Client → `nextNumber` last. READ COMMITTED only (the ledger triggers refuse other levels).
 */
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import type { Tx } from "@/lib/db";
import { Conflict, NotFound, Validation } from "@/lib/errors";
import { dateOnly, dmy, workDateOf } from "@/lib/time";
import {
  addQty,
  clampQtyAtZero,
  costAt,
  D,
  moneyDiff,
  overPlanQty,
  round2,
  signedMoney,
  toBaseQty,
  nextStockValue,
  outflowValue,
  qtyBalance,
  shareByQty,
  valueAtAverage,
  weightedUnitCost,
  workerReturnValue,
  ZERO,
  type Decimal,
  type DecimalLike,
} from "@/lib/money";
import {
  applyEffect,
  BALANCE_TOTALS,
  COST_SIGN,
  DIRECTION,
  effectOf,
  NegativeStockError,
  netReceived,
  type Balance,
  type BaseType,
  type MovementType,
} from "./ledger";
import { isEnded, type ProjectStatus } from "@/modules/projects/status";
import { onTheBill, valueMove, worthOf, type LedgerRow, type Worth } from "./valuation";

export const STOCK_NOT_ENOUGH = (onHand: DecimalLike, needed: DecimalLike) =>
  Conflict("STOCK_NOT_ENOUGH", "الكمية في المخزن أقل من المطلوب", {
    onHand: D(onHand).toFixed(3),
    needed: D(needed).toFixed(3),
  });

// ───────────────────────── reads with locks ─────────────────────────

export async function siteStoreOf(tx: Tx, projectId: string) {
  const s = await tx.store.findFirst({ where: { projectId, kind: "SITE" }, select: { id: true, isActive: true } });
  if (!s) throw NotFound("مخزن الموقع");
  if (!s.isActive) throw Conflict("STORE_INACTIVE", "مخزن الموقع ده موقوف");
  return s.id;
}

/** Locks (creating if needed) the balance row. Callers lock several rows sorted by (storeId, materialId). */
export async function lockBalance(tx: Tx, storeId: string, materialId: string): Promise<LockedBalance> {
  await tx.$executeRaw`
    INSERT INTO "StockBalance" ("storeId", "materialId", "updatedAt") VALUES (${storeId}, ${materialId}, now())
    ON CONFLICT ("storeId", "materialId") DO NOTHING`;
  const rows = await tx.$queryRaw<Record<string, string>[]>`
    SELECT "onHand"::text AS "onHand", "receivedTotal"::text AS "receivedTotal", "issuedTotal"::text AS "issuedTotal",
           "returnedTotal"::text AS "returnedTotal", "returnedToSupplierTotal"::text AS "returnedToSupplierTotal",
           "transferredInTotal"::text AS "transferredInTotal", "transferredOutTotal"::text AS "transferredOutTotal",
           "writtenOffTotal"::text AS "writtenOffTotal", "adjustedInTotal"::text AS "adjustedInTotal",
           "adjustedOutTotal"::text AS "adjustedOutTotal", "value"::text AS "value"
    FROM "StockBalance" WHERE "storeId" = ${storeId} AND "materialId" = ${materialId} FOR UPDATE`;
  const r = rows[0]!;
  const b = { onHand: D(r.onHand!), value: D(r.value!) } as LockedBalance;
  for (const k of BALANCE_TOTALS) b[k] = D(r[k]!);
  return b;
}

/** A locked balance row: the ledger quantities plus the moving-average stock value. */
export type LockedBalance = Balance & { value: Decimal };

async function writeBalance(tx: Tx, storeId: string, materialId: string, b: LockedBalance) {
  const data: Record<string, Decimal> = { onHand: b.onHand, value: b.value };
  for (const k of BALANCE_TOTALS) data[k] = b[k];
  await tx.stockBalance.update({ where: { storeId_materialId: { storeId, materialId } }, data });
}

export interface PlanRow {
  id: string;
  revisedQty: Decimal;
  plannedUnitCost: Decimal | null;
}

export async function lockPlan(tx: Tx, projectId: string, materialId: string): Promise<PlanRow | null> {
  const rows = await tx.$queryRaw<{ id: string; revisedQty: string; plannedUnitCost: string | null }[]>`
    SELECT "id", "revisedQty"::text AS "revisedQty", "plannedUnitCost"::text AS "plannedUnitCost"
    FROM "StockPlan" WHERE "projectId" = ${projectId} AND "materialId" = ${materialId} FOR UPDATE`;
  const r = rows[0];
  return r
    ? { id: r.id, revisedQty: D(r.revisedQty), plannedUnitCost: r.plannedUnitCost ? D(r.plannedUnitCost) : null }
    : null;
}

export type { ProjectStatus };

/** Project status under a share lock (a status change waits for the movement to commit). */
export async function shareProject(tx: Tx, projectId: string) {
  const rows = await tx.$queryRaw<{ id: string; status: ProjectStatus; clientId: string; code: string }[]>`
    SELECT "id", "status"::text AS "status", "clientId", "code" FROM "Project" WHERE "id" = ${projectId} FOR SHARE`;
  if (!rows[0]) throw NotFound("المشروع");
  return rows[0];
}

const HANDED_OVER_ALLOWED = new Set<MovementType>([
  "RETURN_TO_SUPPLIER",
  "TRANSFER_OUT",
  "WRITE_OFF",
  "ADJUST_IN",
  "ADJUST_OUT",
  "REVERSAL",
]);

export function assertProjectAcceptsMovement(status: ProjectStatus, type: MovementType) {
  if (isEnded(status)) throw Conflict("PROJECT_CLOSED", "المشروع مقفول؛ مفيش حركات مخزن عليه");
  if (status === "HANDED_OVER" && !HANDED_OVER_ALLOWED.has(type))
    throw Conflict("PROJECT_HANDED_OVER", "المشروع اتسلّم؛ المسموح بس مرتجع للمورد أو تحويل أو تالف أو تسوية");
}

/** Quantity in the material's base unit (3 dp) through MaterialUnitConversion. */
export async function toBase(tx: Tx, materialId: string, qty: DecimalLike, unitId: string) {
  const m = await tx.material.findUnique({ where: { id: materialId }, select: { baseUnitId: true, isActive: true } });
  if (!m) throw NotFound("الخامة");
  if (unitId === m.baseUnitId) return { qtyBase: toBaseQty(qty, "1"), factor: D("1"), isActive: m.isActive };
  const conv = await tx.materialUnitConversion.findFirst({
    where: { materialId, fromUnitId: unitId, toUnitId: m.baseUnitId },
    select: { factor: true },
  });
  if (!conv) throw Validation("مفيش تحويل من الوحدة دي للوحدة الأساسية للخامة", [{ message: "NO_CONVERSION" }]);
  const qtyBase = toBaseQty(qty, conv.factor);
  if (!qtyBase.gt(0)) throw Validation("الكمية صغيرة جدًا", [{ message: "QTY_POSITIVE" }]);
  return { qtyBase, factor: D(conv.factor), isActive: m.isActive };
}

// ───────────────────────── writes ─────────────────────────

export async function costEntry(
  tx: Tx,
  e: {
    projectId: string;
    sourceId: string;
    amount: Decimal;
    occurredAt: Date;
    note?: string | null;
    source?: "STOCK" | "LABOR";
  },
) {
  if (e.amount.isZero()) return;
  await tx.projectCostEntry.create({
    data: {
      projectId: e.projectId,
      source: e.source ?? "STOCK",
      sourceId: e.sourceId,
      amount: round2(e.amount),
      occurredAt: e.occurredAt,
      note: e.note ?? null,
    },
  });
}

/**
 * Value of a movement against the locked balance, decided before the row is written: outflows take the moving
 * average (all of it when the store empties); a worker return comes back at what it left for (its share of what is
 * out with workers); a count adjustment in comes at the average, or at what the receipts cost when the store is
 * empty; receipts and transfers in carry their own cost (null = uncosted, counted at 0).
 */
export function movementValue(
  type: BaseType,
  qtyBase: DecimalLike,
  locked: LockedBalance,
  ownCost: Decimal | null,
  basis?: CostBasis,
) {
  if (DIRECTION[type] === -1) return outflowValue(qtyBase, locked.onHand, locked.value);
  if (type === "RETURN_FROM_WORKER" || type === "ADJUST_IN") {
    // per base unit: the store's average while it holds something, else what its receipts cost
    const unitCost = locked.onHand.gt(0)
      ? weightedUnitCost(locked.value, locked.onHand)
      : weightedUnitCost(basis?.receivedCost ?? ZERO, basis?.receivedQty ?? ZERO);
    if (type === "RETURN_FROM_WORKER")
      return workerReturnValue(
        qtyBase,
        { qty: qtyBalance([locked.issuedTotal], [locked.returnedTotal]), value: basis?.outValue ?? ZERO },
        unitCost,
      );
    return locked.onHand.gt(0) ? valueAtAverage(qtyBase, locked.onHand, locked.value) : costAt(qtyBase, unitCost);
  }
  return ownCost;
}

/**
 * The posted movements of one store and material that were not reversed, oldest first, each receipt with its live
 * bill: what `valuation.worthOf` replays. Read under the balance lock when a write depends on it.
 */
export async function ledgerRows(tx: Tx, storeId: string, materialId: string): Promise<LedgerRow[]> {
  const rows = await tx.stockMovement.findMany({
    where: { storeId, materialId, status: "POSTED", type: { not: "REVERSAL" }, reversedBy: { is: null } },
    orderBy: [{ postedAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      type: true,
      qtyBase: true,
      totalCost: true,
      supplierId: true,
      clientSupplied: true,
      occurredAt: true,
      postedAt: true,
      billLines: {
        where: { voidedAt: null },
        select: { amount: true, returnedQty: true, createdAt: true, invoice: { select: { date: true } } },
      },
    },
  });
  return rows.map((m) => {
    const bill = m.billLines[0];
    return {
      id: m.id,
      type: m.type as BaseType,
      qty: D(m.qtyBase),
      cost: m.totalCost === null ? null : D(m.totalCost),
      supplierId: m.supplierId,
      clientSupplied: m.clientSupplied,
      day: workDateOf(m.occurredAt),
      postedAt: m.postedAt!,
      bill: bill
        ? {
            amount: D(bill.amount),
            returnedQty: D(bill.returnedQty),
            day: dateOnly(bill.invoice.date),
            at: bill.createdAt,
          }
        : null,
    };
  });
}

/** Costs behind one store's stock of a material that the balance row does not hold. */
export type CostBasis = Pick<Worth, "outValue" | "receivedCost" | "receivedQty">;

/** Read under the balance lock, so it is consistent with the row being changed. */
export const costBasis = async (tx: Tx, storeId: string, materialId: string): Promise<CostBasis> =>
  worthOf(await ledgerRows(tx, storeId, materialId));

/**
 * Applies a POSTED movement to its (already locked) balance: quantities through the ledger rules, the stock value
 * by the movement's totalCost; a reversal passes the `valueDelta` the replay without the movement gives. Never below
 * zero: throws STOCK_NOT_ENOUGH instead of going negative.
 */
export async function applyToBalance(
  tx: Tx,
  m: {
    storeId: string;
    materialId: string;
    type: MovementType;
    qtyBase: DecimalLike;
    reversedType?: MovementType;
    totalCost: DecimalLike | null;
    valueDelta?: Decimal;
  },
  locked: LockedBalance,
): Promise<LockedBalance> {
  try {
    const q = applyEffect(locked, effectOf(m.type, m.qtyBase, m.reversedType));
    const base = (m.type === "REVERSAL" ? m.reversedType : m.type) as BaseType;
    const inflow = DIRECTION[base] === 1;
    const cost = D(m.totalCost ?? "0");
    const delta = m.valueDelta ?? signedMoney(cost, inflow === (m.type !== "REVERSAL") ? 1 : -1);
    const next: LockedBalance = { ...q, value: nextStockValue(locked.value, delta, q.onHand) };
    await writeBalance(tx, m.storeId, m.materialId, next);
    return next;
  } catch (e) {
    if (e instanceof NegativeStockError) throw STOCK_NOT_ENOUGH(e.onHand, e.needed);
    throw e;
  }
}

/** Project cost of a posted movement (receipts and transfers in add, returns to supplier and transfers out remove). */
export async function postCostOf(
  tx: Tx,
  m: { id: string; type: MovementType; totalCost: DecimalLike | null; occurredAt: Date; reversedType?: MovementType },
  projectId: string,
) {
  if (m.totalCost === null) return;
  const base = (m.type === "REVERSAL" ? m.reversedType : m.type) as BaseType;
  const sign = COST_SIGN[base];
  if (!sign) return;
  const s = m.type === "REVERSAL" ? (sign === 1 ? -1 : 1) : sign;
  await costEntry(tx, { projectId, sourceId: m.id, amount: signedMoney(m.totalCost, s), occurredAt: m.occurredAt });
}

export interface PendingRow {
  id: string;
  storeId: string;
  materialId: string;
  type: MovementType;
  status: string;
  qtyBase: string;
  totalCost: string | null;
  occurredAt: Date;
  counterpartMovementId: string | null;
  createdById: string;
}

export async function lockMovement(tx: Tx, id: string): Promise<PendingRow> {
  const rows = await tx.$queryRaw<PendingRow[]>`
    SELECT "id", "storeId", "materialId", "type"::text AS "type", "status"::text AS "status", "qtyBase"::text AS "qtyBase",
           "totalCost"::text AS "totalCost", "occurredAt", "counterpartMovementId", "createdById"
    FROM "StockMovement" WHERE "id" = ${id} FOR UPDATE`;
  if (!rows[0]) throw NotFound("حركة المخزن");
  return rows[0];
}

/**
 * Locks an incoming pending movement in ledger order: for a TRANSFER_IN its TRANSFER_OUT first (FOR NO KEY UPDATE,
 * like the link trigger), then the movement itself.
 */
export async function lockIncoming(tx: Tx, id: string): Promise<PendingRow> {
  const head = await tx.stockMovement.findUnique({ where: { id }, select: { counterpartMovementId: true } });
  if (!head) throw NotFound("حركة المخزن");
  if (head.counterpartMovementId)
    await tx.$queryRaw`SELECT "id" FROM "StockMovement" WHERE "id" = ${head.counterpartMovementId} FOR NO KEY UPDATE`;
  return lockMovement(tx, id);
}

export async function projectOfStore(tx: Tx, storeId: string) {
  const s = await tx.store.findUnique({ where: { id: storeId }, select: { projectId: true } });
  if (!s?.projectId) throw NotFound("مخزن الموقع");
  return s.projectId;
}

/** New plan row (0/0: quantities only ever come from StockPlanRevision rows, DB trigger). */
export async function createPlanRow(tx: Tx, projectId: string, materialId: string, plannedUnitCost: Decimal | null) {
  // concurrent creators (variance approval, change order, plan link) must not collide on the unique key
  await tx.$executeRaw`
    INSERT INTO "StockPlan" ("id", "projectId", "materialId", "plannedQty", "revisedQty", "plannedUnitCost", "updatedAt")
    VALUES (${`sp_${crypto.randomUUID().replaceAll("-", "")}`}, ${projectId}, ${materialId}, 0, 0, ${plannedUnitCost}, now())
    ON CONFLICT ("projectId", "materialId") DO NOTHING`;
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "StockPlan" WHERE "projectId" = ${projectId} AND "materialId" = ${materialId} FOR UPDATE`;
  return rows[0]!.id;
}

/** The only way a plan changes: an insert-only revision (the trigger moves revisedQty, and plannedQty for INITIAL). */
export async function addPlanRevision(
  tx: Tx,
  r: {
    planId: string;
    source: "INITIAL" | "CHANGE_ORDER" | "VARIANCE";
    sourceId: string;
    delta: Decimal;
    actorId: string;
  },
) {
  if (r.delta.isZero()) return;
  await tx.stockPlanRevision.create({
    data: { planId: r.planId, source: r.source, sourceId: r.sourceId, delta: r.delta, createdById: r.actorId },
  });
}

/**
 * Posts a PENDING_APPROVAL incoming movement (variance approved, or a transfer in confirmed). The movement row
 * must already be locked. Bumps the plan by the over-plan quantity at posting time (a change order may have
 * raised the plan meanwhile) and records the revision. Returns the over quantity that went into the plan.
 */
export async function postPendingIncoming(
  tx: Tx,
  actorId: string,
  m: PendingRow,
  opts: { varianceId?: string | null; approvedOverQty?: Decimal | null },
): Promise<Decimal> {
  if (m.status !== "PENDING_APPROVAL") throw Conflict("MOVEMENT_NOT_PENDING", "الحركة دي مش مستنية موافقة");
  const projectId = await projectOfStore(tx, m.storeId);
  const bal = await lockBalance(tx, m.storeId, m.materialId);
  const plan = await lockPlan(tx, projectId, m.materialId);
  const project = await shareProject(tx, projectId);
  assertProjectAcceptsMovement(project.status, m.type);
  const over = overPlanQty({ netReceived: netReceived(bal), qtyBase: m.qtyBase, revisedQty: plan?.revisedQty ?? null });
  if (opts.approvedOverQty && over.gt(opts.approvedOverQty))
    throw Conflict("VARIANCE_GREW", "الزيادة كبرت عن اللي اتطلبت موافقته؛ ارفض الطلب وسجل الاستلام تاني", {
      approved: opts.approvedOverQty.toFixed(3),
      now: over.toFixed(3),
    });
  if (opts.varianceId && over.gt(0)) {
    const planId = plan?.id ?? (await createPlanRow(tx, projectId, m.materialId, null));
    await addPlanRevision(tx, { planId, source: "VARIANCE", sourceId: opts.varianceId, delta: over, actorId });
  }
  const postedAt = new Date();
  await tx.stockMovement.update({ where: { id: m.id }, data: { status: "POSTED", postedAt } });
  await applyToBalance(tx, { ...m, totalCost: m.totalCost }, bal);
  await postCostOf(tx, { id: m.id, type: m.type, totalCost: m.totalCost, occurredAt: m.occurredAt }, projectId);
  return over;
}

/**
 * A receipt on a live supplier bill (or a return on a credit note) already moved the project's cost by that figure:
 * the document is voided first.
 * The database refuses too; this says which bill. Call with the movement locked.
 */
export async function assertReceiptNotBilled(tx: Tx, movementId: string) {
  const line = await tx.purchaseInvoiceLine.findFirst({
    where: { movementId, voidedAt: null },
    select: {
      invoice: {
        select: { id: true, credit: true, number: true, date: true, supplier: { select: { name: true } } },
      },
    },
  });
  if (!line) return;
  const b = line.invoice;
  const which = `${b.number ? `رقم ${b.number} ` : ""}من ${b.supplier.name} بتاريخ ${dmy(b.date)}`;
  if (b.credit)
    throw Conflict("RETURN_CREDITED", `المرتجع ده على إشعار خصم ${which}؛ الغي الإشعار الأول`, { billId: b.id });
  throw Conflict("RECEIPT_BILLED", `الاستلام ده على فاتورة مورد ${which}؛ الغي الفاتورة الأول`, { billId: b.id });
}

/** The receipt whose live bill was recorded net of this return (only bills from before credit notes, 2026-12-27). */
export function billedNetOf(rows: LedgerRow[], back: { id: string; supplierId: string | null }) {
  const x = rows.find((r) => r.id === back.id);
  return rows.find(
    (r) =>
      x &&
      r.supplierId === back.supplierId &&
      r.bill?.returnedQty.gt(0) &&
      r.postedAt <= x.postedAt &&
      onTheBill(x, r.bill),
  );
}

/** A return such a bill counted cannot be undone while the bill lives: it would then charge for too little. */
async function assertReturnNotBilled(tx: Tx, rows: LedgerRow[], back: { id: string; supplierId: string | null }) {
  const billed = billedNetOf(rows, back);
  if (billed) await assertReceiptNotBilled(tx, billed.id);
}

/**
 * Reverses a POSTED movement (REVERSAL row, opposite effect, negating cost entry). The original must be locked
 * (FOR UPDATE / NO KEY UPDATE) before the balance. TRANSFER_IN and REVERSAL rows cannot be reversed (DB trigger too).
 */
export async function reverseInTx(tx: Tx, actorId: string, originalId: string, reason: string) {
  const o = await tx.stockMovement.findUnique({
    where: { id: originalId },
    select: {
      id: true,
      storeId: true,
      materialId: true,
      type: true,
      status: true,
      qty: true,
      unitId: true,
      qtyBase: true,
      unitCost: true,
      totalCost: true,
      supplierId: true,
      contractorId: true,
      reversedBy: { select: { id: true } },
      counterpartOf: { select: { id: true, status: true } },
      variance: { select: { id: true } },
    },
  });
  if (!o) throw NotFound("حركة المخزن");
  if (o.status !== "POSTED") throw Conflict("MOVEMENT_NOT_POSTED", "الحركة دي مش متسجلة؛ مينفعش تتعكس");
  if (o.reversedBy) throw Conflict("ALREADY_REVERSED", "الحركة دي اتعكست قبل كده");
  if (o.type === "REVERSAL" || o.type === "TRANSFER_IN")
    throw Conflict("NOT_REVERSIBLE", "الحركة دي مينفعش تتعكس؛ اعمل تحويل عكسي أو حركة جديدة");
  if (o.type === "TRANSFER_OUT" && o.counterpartOf && o.counterpartOf.status !== "REJECTED")
    throw Conflict("TRANSFER_RECEIVED", "التحويل ده اتستلم أو مستني استلام؛ ارفض الاستلام الأول");
  await assertReceiptNotBilled(tx, o.id);
  const projectId = await projectOfStore(tx, o.storeId);
  const bal = await lockBalance(tx, o.storeId, o.materialId);
  const rows = await ledgerRows(tx, o.storeId, o.materialId);
  if (o.type === "RETURN_TO_SUPPLIER") await assertReturnNotBilled(tx, rows, o);
  const valueDelta = valueMove(
    rows,
    rows.filter((r) => r.id !== o.id),
  );
  // what this movement's approved variance added to the plan goes back with it (balance, then plan)
  const raise = o.variance
    ? await tx.stockPlanRevision.findFirst({
        where: { source: "VARIANCE", sourceId: o.variance.id },
        select: { planId: true, delta: true },
      })
    : null;
  const plan = raise ? await lockPlan(tx, projectId, o.materialId) : null;
  const project = await shareProject(tx, projectId);
  assertProjectAcceptsMovement(project.status, "REVERSAL");
  const now = new Date();
  const rev = await tx.stockMovement.create({
    data: {
      storeId: o.storeId,
      materialId: o.materialId,
      type: "REVERSAL",
      status: "POSTED",
      qty: o.qty,
      unitId: o.unitId,
      qtyBase: o.qtyBase,
      unitCost: o.unitCost,
      totalCost: o.totalCost,
      supplierId: o.supplierId,
      contractorId: o.contractorId,
      reversesMovementId: o.id,
      reason,
      occurredAt: now,
      postedAt: now,
      createdById: actorId,
    },
    select: { id: true },
  });
  await applyToBalance(
    tx,
    {
      storeId: o.storeId,
      materialId: o.materialId,
      type: "REVERSAL",
      qtyBase: o.qtyBase,
      reversedType: o.type,
      totalCost: o.totalCost,
      valueDelta,
    },
    bal,
  );
  await postCostOf(
    tx,
    { id: rev.id, type: "REVERSAL", totalCost: o.totalCost, occurredAt: now, reversedType: o.type },
    projectId,
  );
  // never below zero: a change order may have taken some of the plan back meanwhile
  const planChange = raise && plan ? D(plan.revisedQty.lt(D(raise.delta)) ? plan.revisedQty : raise.delta).neg() : null;
  // the revision is keyed by the reversal: the variance's own key holds the raise
  if (raise && planChange)
    await addPlanRevision(tx, {
      planId: raise.planId,
      source: "VARIANCE",
      sourceId: rev.id,
      delta: planChange,
      actorId,
    });
  await audit(tx, {
    actorId,
    action: "stock.reverse",
    entityType: "StockMovement",
    entityId: rev.id,
    after: { reverses: o.id, type: o.type, qtyBase: o.qtyBase, reason, planChange: planChange?.toFixed(3) },
  });
  return { reversalId: rev.id, projectId };
}

/** Rejects a pending movement; a rejected TRANSFER_IN sends the goods back (its TRANSFER_OUT is reversed). */
export async function rejectPendingInTx(tx: Tx, actorId: string, m: PendingRow, reason: string) {
  if (m.status !== "PENDING_APPROVAL") throw Conflict("MOVEMENT_NOT_PENDING", "الحركة دي مش مستنية موافقة");
  await tx.stockMovement.update({ where: { id: m.id }, data: { status: "REJECTED" } });
  if (m.type === "TRANSFER_IN" && m.counterpartMovementId) {
    await reverseInTx(tx, actorId, m.counterpartMovementId, `رفض استلام التحويل: ${reason}`);
  }
}

/**
 * What the quantity over plan costs: its share of what the delivery itself cost (the price on it, or the value a
 * transfer carries). Only a delivery without a cost is priced from the estimate, and one of a material that is not
 * in the estimate either has no cost to show.
 */
export const overCostOf = (
  overQty: Decimal,
  plannedUnitCost: Decimal | null,
  own: { totalCost: DecimalLike | null; qtyBase: DecimalLike },
) =>
  own.totalCost !== null
    ? shareByQty(overQty, own.qtyBase, own.totalCost)
    : plannedUnitCost
      ? costAt(overQty, plannedUnitCost)
      : null;

export type VarianceData = Prisma.InputJsonValue;
