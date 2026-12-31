/**
 * What one store's goods of one material are worth, worked out again from its movements (pure, no database).
 *
 * A supplier's bill comes days after its delivery. The books are then read as if the billed price had been known from
 * the first day: the receipt costs what was billed, and everything after it is replayed at the moving average (what is
 * on the shelf, what is out with workers, what was lost). So the order in which bills are recorded never matters,
 * voiding a bill puts everything back, and a movement that was reversed never happened (it is not in the rows).
 *
 * Posted movements keep the cost they were posted at; only what is on the shelf and out with workers is read this way.
 */
import {
  addQty,
  clampQtyAtZero,
  D,
  type Decimal,
  moneyDiff,
  outflowValue,
  qtyBalance,
  shareByQty,
  sum,
  weightedUnitCost,
  workerReturnValue,
  ZERO,
} from "@/lib/money";
import type { BaseType } from "./ledger";

const least = (a: Decimal, b: Decimal) => (a.lt(b) ? a : b);

/** A posted movement that was not reversed, in the order it was posted. Quantities are in the base unit. */
export interface LedgerRow {
  id: string;
  type: BaseType;
  qty: Decimal;
  /** What it was posted at; null for a receipt recorded without a price. */
  cost: Decimal | null;
  supplierId: string | null;
  clientSupplied: boolean;
  /** The Cairo day it happened on. */
  day: string;
  postedAt: Date;
  /**
   * The live supplier document line: what was billed for a receipt, or credited for a return to the supplier.
   * `returnedQty` > 0 only on bills recorded net of a return, before credit notes (2026-12-27).
   */
  bill: { amount: Decimal; returnedQty: Decimal; day: string; at: Date } | null;
}

export interface Worth {
  onHand: Decimal;
  value: Decimal;
  /** What is out with workers: issued and not brought back. */
  outQty: Decimal;
  outValue: Decimal;
  /** The receipts and transfers in whose cost is known. */
  receivedQty: Decimal;
  receivedCost: Decimal;
}

/** A supplier return the bill was recorded net of: by the bill's day, and known when it was recorded. */
export const onTheBill = (x: LedgerRow, bill: NonNullable<LedgerRow["bill"]>) =>
  x.day <= bill.day && x.postedAt <= bill.at;

/**
 * A bill recorded net of goods the supplier had already taken back covers only what stayed, so for the replay those
 * goods never came and never went back.
 */
function withoutGoodsTakenBack(rows: LedgerRow[]): Map<string, Decimal> {
  const left = new Map(rows.map((r) => [r.id, r.qty]));
  rows.forEach((r, i) => {
    if (!r.bill?.returnedQty.gt(0)) return;
    let rest = r.bill.returnedQty;
    left.set(r.id, clampQtyAtZero(qtyBalance([r.qty], [rest])));
    for (const x of rows.slice(i + 1)) {
      if (x.type !== "RETURN_TO_SUPPLIER" || x.supplierId !== r.supplierId || !onTheBill(x, r.bill)) continue;
      const q = least(left.get(x.id)!, rest);
      left.set(x.id, qtyBalance([left.get(x.id)!], [q]));
      rest = qtyBalance([rest], [q]);
    }
  });
  return left;
}

export function worthOf(rows: LedgerRow[]): Worth {
  const quantity = withoutGoodsTakenBack(rows);
  let onHand = ZERO;
  let value = ZERO;
  let outQty = ZERO;
  let outValue = ZERO;
  let receivedQty = ZERO;
  let receivedCost = ZERO;
  // used before anything was there to cover it (its own delivery was reversed or went back): the next goods cover it
  let owedToWorkers = ZERO;
  let owedLost = ZERO;

  const put = (qty: Decimal, cost: Decimal) => {
    const toWorkers = least(owedToWorkers, qty);
    const toLost = least(owedLost, qtyBalance([qty], [toWorkers]));
    const workersPart = toWorkers.gt(0) ? shareByQty(toWorkers, qty, cost) : ZERO;
    const covered = addQty(toWorkers, toLost);
    owedToWorkers = qtyBalance([owedToWorkers], [toWorkers]);
    owedLost = qtyBalance([owedLost], [toLost]);
    outValue = sum([outValue, workersPart]);
    onHand = addQty(onHand, qty);
    const stays = covered.gt(0) ? moneyDiff(cost, shareByQty(covered, qty, cost)) : cost;
    value = onHand.gt(0) ? sum([value, stays]) : ZERO;
  };
  const take = (qty: Decimal, workers: boolean, credited?: Decimal) => {
    // what the supplier credited for goods they took back is what those goods were worth
    const worth = onHand.gt(0) ? (credited ?? outflowValue(qty, onHand, value)) : ZERO;
    const missing = onHand.gt(0) ? clampQtyAtZero(qtyBalance([qty], [onHand])) : qty;
    onHand = qtyBalance([onHand], [qty]);
    value = onHand.gt(0) && worth.lt(value) ? moneyDiff(value, worth) : ZERO;
    if (workers) {
      outQty = addQty(outQty, qty);
      outValue = sum([outValue, worth]);
      owedToWorkers = addQty(owedToWorkers, missing);
    } else owedLost = addQty(owedLost, missing);
  };

  for (const r of rows) {
    const qty = quantity.get(r.id)!;
    if (!qty.gt(0)) continue;
    switch (r.type) {
      case "RECEIPT":
      case "TRANSFER_IN": {
        const cost = r.bill?.amount ?? r.cost;
        if (cost) {
          receivedQty = addQty(receivedQty, qty);
          receivedCost = sum([receivedCost, cost]);
        }
        put(qty, cost ?? ZERO);
        break;
      }
      case "ADJUST_IN":
        put(qty, r.cost ?? ZERO);
        break;
      case "RETURN_FROM_WORKER": {
        const unitCost = onHand.gt(0) ? weightedUnitCost(value, onHand) : weightedUnitCost(receivedCost, receivedQty);
        // goods nothing had covered yet come back first: they cost nothing so far, and need no cover any more
        const uncovered = least(owedToWorkers, qty);
        owedToWorkers = qtyBalance([owedToWorkers], [uncovered]);
        outQty = qtyBalance([outQty], [uncovered]);
        onHand = addQty(onHand, uncovered);
        const rest = qtyBalance([qty], [uncovered]);
        if (!rest.gt(0)) break;
        const back = workerReturnValue(rest, { qty: outQty, value: outValue }, unitCost);
        outQty = clampQtyAtZero(qtyBalance([outQty], [rest]));
        outValue = back.lt(outValue) ? moneyDiff(outValue, back) : ZERO;
        put(rest, back);
        break;
      }
      case "ISSUE":
        take(qty, true);
        break;
      case "RETURN_TO_SUPPLIER":
        take(qty, false, r.bill?.amount);
        break;
      default:
        take(qty, false);
    }
  }
  return { onHand, value, outQty, outValue, receivedQty, receivedCost };
}

/** A part of a delivery the supplier took back: how much, and what the return took off the site's cost. */
export interface TakenBack {
  day: string;
  qty: Decimal;
  cost: Decimal;
}

/** What suppliers took back, by delivery: each return comes out of that supplier's newest delivery before it. */
export function takenBackByReceipt(rows: LedgerRow[]): Map<string, TakenBack[]> {
  const out = new Map<string, TakenBack[]>();
  rows.forEach((x, i) => {
    if (x.type !== "RETURN_TO_SUPPLIER") return;
    let restQty = x.qty;
    let restCost = x.cost ?? ZERO;
    for (const r of rows.slice(0, i).reverse()) {
      if (!restQty.gt(0)) break;
      if (r.type !== "RECEIPT" || r.clientSupplied || r.supplierId !== x.supplierId) continue;
      const parts = out.get(r.id) ?? [];
      const here = clampQtyAtZero(
        qtyBalance(
          [r.qty],
          parts.map((p) => p.qty),
        ),
      );
      const qty = least(here, restQty);
      if (!qty.gt(0)) continue;
      const cost = shareByQty(qty, restQty, restCost);
      out.set(r.id, [...parts, { day: x.day, qty, cost }]);
      restQty = qtyBalance([restQty], [qty]);
      restCost = moneyDiff(restCost, cost);
    }
  });
  return out;
}

/** What had gone back of one delivery by the day of the supplier's bill (the paper charges for the rest). */
export function takenBackBy(parts: TakenBack[] | undefined, day: string): { qty: Decimal; cost: Decimal } {
  const before = (parts ?? []).filter((p) => p.day <= day);
  return {
    qty: before.reduce((q, p) => addQty(q, p.qty), ZERO),
    cost: sum(before.map((p) => p.cost)),
  };
}

/**
 * How a change (a bill, its void, a reversal) moves the store's value. It may be more than the change of cost: a bill
 * net of a supplier return also gives the shelf back what that return had taken off at the average price.
 */
export const valueMove = (before: LedgerRow[], after: LedgerRow[]): Decimal =>
  moneyDiff(worthOf(after).value, worthOf(before).value);
