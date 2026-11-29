/**
 * Pure stock-ledger rules (docs/modules/05-projects-inventory.md, .claude/skills/stock-movement). No DB here:
 * which running total a movement type feeds, its direction, the effect of a REVERSAL, and the over-plan check.
 * Arithmetic goes through src/lib/money.ts. `service.ts` applies these inside the locked transaction; the DB
 * CHECK `stock_balance_on_hand_identity` re-asserts the same identity.
 */
import { addQty, D, qtyBalance, signedQty, ZERO, type Decimal, type DecimalLike } from "@/lib/money";

export const MOVEMENT_TYPES = [
  "RECEIPT",
  "ISSUE",
  "RETURN_FROM_WORKER",
  "RETURN_TO_SUPPLIER",
  "TRANSFER_OUT",
  "TRANSFER_IN",
  "WRITE_OFF",
  "ADJUST_IN",
  "ADJUST_OUT",
  "REVERSAL",
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];
export type BaseType = Exclude<MovementType, "REVERSAL">;

export const BALANCE_TOTALS = [
  "receivedTotal",
  "issuedTotal",
  "returnedTotal",
  "returnedToSupplierTotal",
  "transferredInTotal",
  "transferredOutTotal",
  "writtenOffTotal",
  "adjustedInTotal",
  "adjustedOutTotal",
] as const;
export type BalanceTotal = (typeof BALANCE_TOTALS)[number];

export const TOTAL_FOR: Record<BaseType, BalanceTotal> = {
  RECEIPT: "receivedTotal",
  ISSUE: "issuedTotal",
  RETURN_FROM_WORKER: "returnedTotal",
  RETURN_TO_SUPPLIER: "returnedToSupplierTotal",
  TRANSFER_IN: "transferredInTotal",
  TRANSFER_OUT: "transferredOutTotal",
  WRITE_OFF: "writtenOffTotal",
  ADJUST_IN: "adjustedInTotal",
  ADJUST_OUT: "adjustedOutTotal",
};

/** +1 adds to on-hand, −1 takes from it. */
export const DIRECTION: Record<BaseType, 1 | -1> = {
  RECEIPT: 1,
  ISSUE: -1,
  RETURN_FROM_WORKER: 1,
  RETURN_TO_SUPPLIER: -1,
  TRANSFER_IN: 1,
  TRANSFER_OUT: -1,
  WRITE_OFF: -1,
  ADJUST_IN: 1,
  ADJUST_OUT: -1,
};

export const isOutgoing = (t: BaseType) => DIRECTION[t] === -1;

/** Types whose quantity counts against the stock plan ("net received", phase 4 Q11). */
export const PLAN_TYPES: ReadonlySet<BaseType> = new Set<BaseType>(["RECEIPT", "TRANSFER_IN"]);

/** Cost effect on the project (ProjectCostEntry): receipts/transfers in add cost, returns/transfers out remove it. */
export const COST_SIGN: Partial<Record<BaseType, 1 | -1>> = {
  RECEIPT: 1,
  TRANSFER_IN: 1,
  RETURN_TO_SUPPLIER: -1,
  TRANSFER_OUT: -1,
};

/** Movement types the field roles may record (phase 4 Q9); transfers and adjustments are staff-only. */
export const FIELD_TYPES = ["RECEIPT", "ISSUE", "RETURN_FROM_WORKER", "RETURN_TO_SUPPLIER", "WRITE_OFF"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export type Balance = { onHand: Decimal } & Record<BalanceTotal, Decimal>;

export const emptyBalance = (): Balance => ({
  onHand: ZERO,
  receivedTotal: ZERO,
  issuedTotal: ZERO,
  returnedTotal: ZERO,
  returnedToSupplierTotal: ZERO,
  transferredInTotal: ZERO,
  transferredOutTotal: ZERO,
  writtenOffTotal: ZERO,
  adjustedInTotal: ZERO,
  adjustedOutTotal: ZERO,
});

export interface Effect {
  total: BalanceTotal;
  totalDelta: Decimal;
  onHandDelta: Decimal;
}

/**
 * Effect of posting a movement. A REVERSAL undoes its original: the original's total goes down by the same
 * quantity and on-hand moves the other way.
 */
export function effectOf(type: MovementType, qtyBase: DecimalLike, reversedType?: MovementType): Effect {
  if (type === "REVERSAL") {
    if (!reversedType || reversedType === "REVERSAL") throw new Error("REVERSAL_NEEDS_ORIGINAL");
    return {
      total: TOTAL_FOR[reversedType],
      totalDelta: signedQty(qtyBase, -1),
      onHandDelta: signedQty(qtyBase, DIRECTION[reversedType] === 1 ? -1 : 1),
    };
  }
  return {
    total: TOTAL_FOR[type],
    totalDelta: signedQty(qtyBase, 1),
    onHandDelta: signedQty(qtyBase, DIRECTION[type]),
  };
}

export class NegativeStockError extends Error {
  constructor(
    public onHand: Decimal,
    public needed: Decimal,
  ) {
    super("NEGATIVE_STOCK");
  }
}

/** New balance after an effect; throws NegativeStockError when on-hand (or a total) would go below zero. */
export function applyEffect<B extends Balance>(b: B, e: Effect): B {
  const onHand = addQty(b.onHand, e.onHandDelta);
  const total = addQty(b[e.total], e.totalDelta);
  if (onHand.isNegative() || total.isNegative()) throw new NegativeStockError(b.onHand, D(e.onHandDelta).abs());
  return { ...b, onHand, [e.total]: total };
}

/** onHand recomputed from the totals (the DB CHECK identity). */
export const onHandFromTotals = (b: Record<BalanceTotal, DecimalLike>) =>
  qtyBalance(
    [b.receivedTotal, b.transferredInTotal, b.returnedTotal, b.adjustedInTotal],
    [b.issuedTotal, b.returnedToSupplierTotal, b.transferredOutTotal, b.writtenOffTotal, b.adjustedOutTotal],
  );

/** Net received against the plan: receipts + transfers in − returns to supplier (phase 4 Q11). */
export const netReceived = (b: {
  receivedTotal: DecimalLike;
  transferredInTotal: DecimalLike;
  returnedToSupplierTotal: DecimalLike;
}) => qtyBalance([b.receivedTotal, b.transferredInTotal], [b.returnedToSupplierTotal]);
