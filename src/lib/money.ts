/**
 * The ONLY place that does money/quantity arithmetic and rounding. See .claude/skills/money-math.
 * Rule: line totals rounded to 2 dp (half-up) → sum → supervision % on subtotal → discount → tax.
 */
import Decimal from "decimal.js";
import { z } from "zod";
import { normalizeNumberInput } from "./digits";

Decimal.set({ precision: 34, rounding: Decimal.ROUND_HALF_UP });

/**
 * Money and quantities are Decimals or decimal strings — never JS numbers (CLAUDE.md "Money").
 * The structural member accepts Prisma.Decimal (decimal.js API) but not `number`, which has no isNegative().
 */
export type DecimalLike = Decimal | string | { isNegative(): boolean; toString(): string };
export { Decimal };

export const D = (x: DecimalLike): Decimal => (x instanceof Decimal ? x : new Decimal(x.toString()));
export const ZERO = new Decimal(0);
const ONE = new Decimal(1);

export const round2 = (x: DecimalLike) => D(x).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
export const round3 = (x: DecimalLike) => D(x).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
export const round4 = (x: DecimalLike) => D(x).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
export const sum = (xs: DecimalLike[]) => xs.reduce<Decimal>((a, b) => a.plus(D(b)), ZERO);

export const lineTotal = (qty: DecimalLike, unitPrice: DecimalLike) => round2(D(qty).times(D(unitPrice)));

/** Price after a signed percentage change ("+7" → ×1.07), 4 dp. Bulk price updates. */
export const applyPctChange = (price: DecimalLike, pct: DecimalLike) =>
  round4(D(price).times(ONE.plus(D(pct).div(100))));

/** Price per base unit from a price per purchase unit (1 purchase unit = factor base units), 4 dp. */
export const perBaseUnit = (pricePerUnit: DecimalLike, factor: DecimalLike) => round4(D(pricePerUnit).div(D(factor)));

/**
 * A number read from a spreadsheet cell (exceljs gives JS numbers) as a decimal string: 15 significant digits
 * drop float noise ("0.30000000000000004" → "0.3"). The only place a JS number becomes money/quantity text.
 */
export const fromSpreadsheetNumber = (n: number): string => new Decimal(n.toPrecision(15)).toFixed();

/** A percent-formatted spreadsheet cell ("5%" is stored as 0.05) as a percent string ("5"). */
export const fromSpreadsheetPercent = (n: number): string => new Decimal(n.toPrecision(15)).times(100).toFixed();

/** Quantity in base units (1 entered unit = factor base units), 3 dp. Stock movements. */
export const toBaseQty = (qty: DecimalLike, factor: DecimalLike) => round3(D(qty).times(D(factor)));
/** A base-unit quantity shown in another unit of the material (3 dp). */
export const fromBaseQty = (qtyBase: DecimalLike, factor: DecimalLike) => round3(D(qtyBase).div(D(factor)));

export interface ComponentInput {
  materialId: string;
  qtyPerUnit: DecimalLike;
  wastePct: DecimalLike; // e.g. "5" = 5%
  unitPrice: DecimalLike; // per material base unit
}

/** Material cost for ONE unit of a catalog item (4 dp). */
export const materialUnitCost = (components: ComponentInput[]) =>
  round4(
    sum(
      components.map((c) =>
        D(c.qtyPerUnit)
          .times(ONE.plus(D(c.wastePct).div(100)))
          .times(D(c.unitPrice)),
      ),
    ),
  );

export interface EstimateLineInput {
  qty: DecimalLike;
  materialUnitCost: DecimalLike;
  laborUnitCost: DecimalLike;
  overrideUnitPrice?: DecimalLike | null;
  clientSuppliedMaterials?: boolean;
}

export const lineUnitPrice = (l: EstimateLineInput) => {
  if (l.overrideUnitPrice !== undefined && l.overrideUnitPrice !== null) return round4(l.overrideUnitPrice);
  const materials = l.clientSuppliedMaterials ? ZERO : D(l.materialUnitCost);
  return round4(materials.plus(D(l.laborUnitCost)));
};

export function estimateTotals(
  lines: EstimateLineInput[],
  opts: {
    supervisionPct: DecimalLike;
    discount?: DecimalLike;
    taxPct?: DecimalLike;
    /** What the client pays for materials himself, and whether the supervision % is also taken on it. */
    clientMaterials?: DecimalLike;
    superviseClientMaterials?: boolean;
  },
) {
  let subtotalMaterials = ZERO;
  let subtotalLabor = ZERO;
  let directCost = ZERO;
  const lineTotals: Decimal[] = [];

  for (const l of lines) {
    const total = lineTotal(l.qty, lineUnitPrice(l));
    lineTotals.push(total);
    directCost = directCost.plus(total);
    // split for reporting (overridden lines are attributed proportionally to their computed split)
    const mat = l.clientSuppliedMaterials ? ZERO : D(l.materialUnitCost);
    const lab = D(l.laborUnitCost);
    const base = mat.plus(lab);
    const matShare = base.isZero() ? ZERO : round2(total.times(mat).div(base));
    subtotalMaterials = subtotalMaterials.plus(matShare);
    subtotalLabor = subtotalLabor.plus(total.minus(matShare));
  }

  const clientMaterialsTotal = round2(opts.clientMaterials ?? ZERO);
  const supervised = opts.superviseClientMaterials ? directCost.plus(clientMaterialsTotal) : directCost;
  const supervisionAmount = round2(supervised.times(D(opts.supervisionPct)).div(100));
  const discount = round2(opts.discount ?? ZERO);
  const taxable = directCost.plus(supervisionAmount).minus(discount);
  const taxAmount = round2(taxable.times(D(opts.taxPct ?? ZERO)).div(100));
  const grandTotal = round2(taxable.plus(taxAmount));

  return {
    lineTotals,
    subtotalMaterials,
    subtotalLabor,
    directCost,
    supervisionAmount,
    discount,
    taxAmount,
    grandTotal,
    clientMaterialsTotal,
    /** What the whole finishing costs the client: what he owes the company plus what he buys himself. */
    finishingCost: finishingCost(grandTotal, clientMaterialsTotal),
  };
}

export const finishingCost = (grandTotal: DecimalLike, clientMaterialsTotal: DecimalLike) =>
  round2(D(grandTotal).plus(D(clientMaterialsTotal)));

/** A quantity measured from the rooms: Σ measure × factor + extra, never below zero (3 dp). */
export const measuredQty = (measured: DecimalLike, factor: DecimalLike, extra: DecimalLike) =>
  clampQtyAtZero(D(measured).times(D(factor)).plus(D(extra)));

/** What a measure sheet comes to: its rows are added exact and rounded once, never below zero (3 dp). */
export const measureSheetQty = (rows: DecimalLike[]) => clampQtyAtZero(sum(rows));

/**
 * Splits a paper's net total over its lines in proportion to their printed amounts (2 dp each, Σ = net): what the
 * discount of an invoice does to every line. All amounts zero: equal shares.
 */
export function splitByAmounts(net: DecimalLike, amounts: DecimalLike[]): Decimal[] {
  if (amounts.length === 0) return [];
  const total = sum(amounts);
  const parts = amounts.map((a) => (total.isZero() ? D(net).div(amounts.length) : D(net).times(D(a)).div(total)));
  const out = parts.map((p) => p.toDecimalPlaces(2, Decimal.ROUND_DOWN));
  // the piastres left over go one by one to the lines that lost the most, so no share is ever negative
  let left = round2(net).minus(sum(out)).times(100).toNumber();
  const order = parts
    .map((p, i) => ({ i, lost: p.minus(out[i]!) }))
    .sort((a, b) => b.lost.cmp(a.lost) || a.i - b.i)
    .map((x) => x.i);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) out[order[k]!] = out[order[k]!]!.plus("0.01");
  return out;
}

/** What a paper of the client's comes to once its payments are in: open amount, and what was paid above it. */
export const purchaseBalance = (net: DecimalLike, paid: DecimalLike) => {
  const diff = round2(D(net).minus(D(paid)));
  return { open: diff.isNegative() ? ZERO : diff, over: diff.isNegative() ? diff.negated() : ZERO };
};

/** One BOM row of an estimate line: total quantity (3 dp, display) and cost (2 dp). */
export const componentLine = (
  lineQty: DecimalLike,
  c: { qtyPerUnit: DecimalLike; wastePct: DecimalLike; unitPrice: DecimalLike },
) => {
  const q = D(lineQty)
    .times(D(c.qtyPerUnit))
    .times(ONE.plus(D(c.wastePct).div(100)));
  return { totalQty: round3(q), totalCost: round2(q.times(D(c.unitPrice))) };
};

/** Quantity of a suggested bundle item ("بند بياخد معاه"): parent qty × ratio, 3 dp. */
export const bundleQty = (parentQty: DecimalLike, ratio: DecimalLike) => round3(D(parentQty).times(D(ratio)));

/** Σ line totals per section (line totals are already rounded to 2 dp). */
export function sectionSubtotals(lines: { sectionId: string; lineTotal: DecimalLike }[]): Map<string, Decimal> {
  const m = new Map<string, Decimal>();
  for (const l of lines) m.set(l.sectionId, (m.get(l.sectionId) ?? ZERO).plus(D(l.lineTotal)));
  return m;
}

/**
 * Internal margin (never shown to clients): what the office keeps above the computed cost.
 * cost = Σ round2(qty × (materials + labour)) using the computed (not overridden) unit costs;
 * margin = grandTotal − tax − cost; marginPct = margin / (grandTotal − tax) × 100 (2 dp).
 */
export function estimateMargin(
  lines: {
    qty: DecimalLike;
    materialUnitCost: DecimalLike;
    laborUnitCost: DecimalLike;
    clientSuppliedMaterials?: boolean;
  }[],
  totals: { grandTotal: DecimalLike; taxAmount: DecimalLike },
) {
  const cost = sum(
    lines.map((l) =>
      lineTotal(l.qty, D(l.clientSuppliedMaterials ? ZERO : l.materialUnitCost).plus(D(l.laborUnitCost))),
    ),
  );
  const revenue = D(totals.grandTotal).minus(D(totals.taxAmount));
  const margin = round2(revenue.minus(cost));
  const marginPct = revenue.isZero() ? ZERO : round2(margin.div(revenue).times(100));
  return { cost: round2(cost), margin, marginPct };
}

/**
 * Splits a total by percentages (2 dp each) so that Σ = total: the last share that has a percentage carries the
 * rounding of the others (a 0 % term stays 0). No share is ever negative: on a total of a few piastres the carried
 * rounding can be more than the share itself, and then it is taken back from the largest shares.
 */
export function splitByPercents(total: DecimalLike, pcts: DecimalLike[]): Decimal[] {
  const t = D(total);
  const out = pcts.map((p) => round2(t.times(D(p)).div(100)));
  if (out.length === 0) return out;
  let last = out.length - 1;
  while (last > 0 && D(pcts[last]!).isZero()) last--;
  out[last] = t.minus(sum(out.filter((_, k) => k !== last)));
  const piastre = new Decimal("0.01");
  while (out[last]!.isNegative() && !t.isNegative()) {
    let donor = -1;
    out.forEach((s, k) => {
      if (k !== last && s.gt(0) && (donor === -1 || s.gt(out[donor]!))) donor = k;
    });
    if (donor === -1) break;
    out[donor] = out[donor]!.minus(piastre);
    out[last] = out[last]!.plus(piastre);
  }
  return out;
}

export const percentsSumTo100 = (pcts: DecimalLike[]) => sum(pcts).eq(100);

/**
 * Quotation / invoice totals: round each line (qty × unit price) to 2 dp, sum, minus the discount (2 dp).
 * Throws when the discount is larger than the subtotal (callers turn it into a 422 before writing).
 */
export function quotationTotals(lines: { qty: DecimalLike; unitPrice: DecimalLike }[], discount: DecimalLike = ZERO) {
  const lineTotals = lines.map((l) => lineTotal(l.qty, l.unitPrice));
  const subtotal = sum(lineTotals);
  const disc = round2(discount);
  if (disc.isNegative() || disc.gt(subtotal)) throw new RangeError("DISCOUNT_TOO_LARGE");
  return { lineTotals, subtotal, discount: disc, total: subtotal.minus(disc) };
}

/** BOM roll-up: total base-unit quantity per material for a set of lines. */
export function bomRollup(
  lines: { qty: DecimalLike; components: Omit<ComponentInput, "unitPrice">[] }[],
): Map<string, Decimal> {
  const acc = new Map<string, Decimal>();
  for (const l of lines) {
    for (const c of l.components) {
      const q = D(l.qty)
        .times(D(c.qtyPerUnit))
        .times(ONE.plus(D(c.wastePct).div(100)));
      acc.set(c.materialId, (acc.get(c.materialId) ?? ZERO).plus(q));
    }
  }
  for (const [k, v] of acc) acc.set(k, round3(v));
  return acc;
}

// ───────────────────────── stock ledger quantities (phase 4) ─────────────────────────

/** Signed on-hand change of a movement: direction (+1 in, −1 out) × qty (3 dp). */
export const signedQty = (qtyBase: DecimalLike, direction: 1 | -1) => round3(D(qtyBase).times(direction));

/** a + b on quantities (3 dp). */
export const addQty = (a: DecimalLike, b: DecimalLike) => round3(D(a).plus(D(b)));

/** Σ over named quantities with signs: plus − minus (3 dp). */
export const qtyBalance = (plus: DecimalLike[], minus: DecimalLike[]) => round3(sum(plus).minus(sum(minus)));

/**
 * Over-plan quantity of an incoming movement: how far (net received + qty) exceeds the revised plan, capped at qty.
 * No plan row (null) → the whole quantity is over plan. Zero means "within plan".
 */
export function overPlanQty(input: { netReceived: DecimalLike; qtyBase: DecimalLike; revisedQty: DecimalLike | null }) {
  const qty = round3(input.qtyBase);
  if (input.revisedQty === null) return qty;
  const over = round3(D(input.netReceived).plus(qty).minus(D(input.revisedQty)));
  if (!over.gt(0)) return ZERO;
  return over.lt(qty) ? over : qty;
}

/** Store-tab maths: remaining to receive (never negative) and variance (+ over plan, − under), 3 dp. */
export function planProgress(input: { revisedQty: DecimalLike | null; netReceived: DecimalLike }) {
  const variance = round3(D(input.netReceived).minus(D(input.revisedQty ?? ZERO)));
  return { remaining: variance.isNegative() ? variance.neg() : ZERO, variance };
}

/** Plan bar: received share of the plan in % (0–100+, 1 dp); null when there is no plan quantity. */
export const planPercent = (netReceived: DecimalLike, revisedQty: DecimalLike) =>
  D(revisedQty).isZero()
    ? null
    : D(netReceived).div(D(revisedQty)).times(100).toDecimalPlaces(1, Decimal.ROUND_HALF_UP);

/** Movement cost: qty (entered unit) × unit cost (per entered unit), 2 dp. */
export const movementCost = (qty: DecimalLike, unitCost: DecimalLike) => lineTotal(qty, unitCost);

/**
 * Weighted average cost per base unit of the stock received into a store (4 dp): Σ cost / Σ qty of the posted
 * incoming movements (net of their reversals). Zero qty → zero.
 */
export const weightedUnitCost = (totalCost: DecimalLike, totalQtyBase: DecimalLike) =>
  D(totalQtyBase).isZero() ? ZERO : round4(D(totalCost).div(D(totalQtyBase)));

/** Cost of a base quantity at a base-unit cost (2 dp); unit cost per entered unit for display (4 dp). */
export const costAt = (qtyBase: DecimalLike, unitCostBase: DecimalLike) => round2(D(qtyBase).times(D(unitCostBase)));
export const perEnteredUnit = (totalCost: DecimalLike, qty: DecimalLike) =>
  D(qty).isZero() ? ZERO : round4(D(totalCost).div(D(qty)));

/** Signed money (2 dp): amount × sign. Cost entries for reversals and voids are negative. */
export const signedMoney = (amount: DecimalLike, sign: 1 | -1) => round2(D(amount).times(sign));

/**
 * Change-order totals: each line round2(qtyDelta × unit price) (negative for removed work) → subtotal →
 * supervision % on the subtotal (same rule as estimates) → total.
 */
export function changeOrderTotals(
  lines: { qtyDelta: DecimalLike; unitPrice: DecimalLike }[],
  supervisionPct: DecimalLike,
) {
  const lineTotals = lines.map((l) => lineTotal(l.qtyDelta, l.unitPrice));
  const subtotal = sum(lineTotals);
  const supervisionAmount = round2(subtotal.times(D(supervisionPct)).div(100));
  return { lineTotals, subtotal, supervisionAmount, total: round2(subtotal.plus(supervisionAmount)) };
}

/**
 * Base-unit cost per material of a BOM, 4 dp: Σ qty × price / Σ qty over the lines whose materials the company
 * buys. A material that only the client supplies costs 0 (Q11).
 */
export function bomUnitCosts(
  lines: { qty: DecimalLike; clientSuppliedMaterials?: boolean; components: ComponentInput[] }[],
): Map<string, Decimal> {
  const qty = new Map<string, Decimal>();
  const cost = new Map<string, Decimal>();
  for (const l of lines) {
    for (const c of l.components) {
      const q = D(l.qty)
        .times(D(c.qtyPerUnit))
        .times(ONE.plus(D(c.wastePct).div(100)));
      if (!qty.has(c.materialId)) qty.set(c.materialId, ZERO);
      // what the client brings is not bought: it has no say in what the bought quantity costs per unit
      if (l.clientSuppliedMaterials) continue;
      qty.set(c.materialId, qty.get(c.materialId)!.plus(q));
      cost.set(c.materialId, (cost.get(c.materialId) ?? ZERO).plus(q.times(D(c.unitPrice))));
    }
  }
  const out = new Map<string, Decimal>();
  for (const [k, q] of qty) out.set(k, q.isZero() ? ZERO : round4(cost.get(k)!.div(q)));
  return out;
}

/** Signed BOM delta of a change order: Σ qtyDelta × qtyPerUnit × (1 + waste) per material (3 dp, may be negative). */
export function bomDelta(
  lines: { qtyDelta: DecimalLike; components: Omit<ComponentInput, "unitPrice">[] }[],
): Map<string, Decimal> {
  const acc = new Map<string, Decimal>();
  for (const l of lines) {
    for (const c of l.components) {
      const q = D(l.qtyDelta)
        .times(D(c.qtyPerUnit))
        .times(ONE.plus(D(c.wastePct).div(100)));
      acc.set(c.materialId, (acc.get(c.materialId) ?? ZERO).plus(q));
    }
  }
  for (const [k, v] of acc) acc.set(k, round3(v));
  return acc;
}

/**
 * Stock value leaving with an outflow at the moving average: value × qty / onHand (2 dp); all of it when the
 * outflow empties the store, so no residue stays behind.
 */
export const outflowValue = (qtyBase: DecimalLike, onHand: DecimalLike, value: DecimalLike) => {
  if (D(onHand).lte(D(qtyBase))) return round2(value);
  return round2(D(value).times(D(qtyBase)).div(D(onHand)));
};

/** Value of an inflow priced at the current moving average (count adjustments); 0 when empty. */
export const valueAtAverage = (qtyBase: DecimalLike, onHand: DecimalLike, value: DecimalLike) =>
  D(onHand).isZero() ? ZERO : round2(D(value).times(D(qtyBase)).div(D(onHand)));

/** A part's share of an amount, by quantity (2 dp): amount × part / whole; all of it when the part is the whole. */
export const shareByQty = (partQty: DecimalLike, wholeQty: DecimalLike, amount: DecimalLike) =>
  D(wholeQty).lte(D(partQty)) ? round2(amount) : round2(D(amount).times(D(partQty)).div(D(wholeQty)));

/**
 * Value of what a worker brings back: its share of what is out with workers (issued − returned, at the value it
 * left the store for), and all that is left of it when everything out comes back, so no piastre stays behind.
 * The store's own average cannot say this: the store may be empty (everything was issued in the morning), or hold
 * a few grams whose value is mostly rounding. Goods that left without a price come back without one (the supplier's
 * bill prices them wherever they are). Only what is beyond what is known to be out takes `unitCost` (the store's
 * average, else what its receipts cost).
 */
export function workerReturnValue(
  qtyBase: DecimalLike,
  out: { qty: DecimalLike; value: DecimalLike },
  unitCost: DecimalLike,
) {
  const q = D(qtyBase);
  const outQty = D(out.qty);
  const outValue = D(out.value).isNegative() ? ZERO : D(out.value);
  if (!outQty.gt(0)) return costAt(q, unitCost);
  if (q.lte(outQty)) return shareByQty(q, outQty, outValue);
  return round2(outValue.plus(q.minus(outQty).times(D(unitCost))));
}

/** Stock value after a change: never below zero, and zero once nothing is on hand. */
export const nextStockValue = (value: DecimalLike, delta: DecimalLike, onHandAfter: DecimalLike) => {
  if (D(onHandAfter).isZero()) return ZERO;
  const v = round2(D(value).plus(D(delta)));
  return v.isNegative() ? ZERO : v;
};

/** a − b on money (2 dp). */
export const moneyDiff = (a: DecimalLike, b: DecimalLike) => round2(D(a).minus(D(b)));

/** What stays with the company of a contractor's work until he hands it over (خصم لحين التسليم). */
export const heldBack = (value: DecimalLike, pct: DecimalLike) => round2(D(value).times(D(pct)).div(100));

/** x < pct % of `of` (low on-hand: under 10 % of the revised plan). */
export const belowPercentOf = (x: DecimalLike, of: DecimalLike, pct: DecimalLike) =>
  D(x).lt(D(of).times(D(pct)).div(100));

/** max(0, x) on quantities (3 dp): a plan row never goes below zero when a change order removes work. */
export const clampMoneyAtZero = (x: DecimalLike) => (D(x).isNegative() ? ZERO : round2(x));
export const clampQtyAtZero = (x: DecimalLike) => (D(x).isNegative() ? ZERO : round3(x));

// ───────────── client finance and custody (phase 7) ─────────────

/** What is still due on an invoice: total − paid, never below zero (2 dp). */
export const invoiceOpenAmount = (total: DecimalLike, paid: DecimalLike) => {
  const open = round2(D(total).minus(D(paid)));
  return open.isNegative() ? ZERO : open;
};

/**
 * Spreads a payment over invoices in the given order (the caller sorts, e.g. oldest due first): each takes
 * min(open, left). Returns the allocations (> 0 only) and what is left unallocated (credit). 2 dp throughout.
 */
export function allocateInOrder(amount: DecimalLike, invoices: { id: string; open: DecimalLike }[]) {
  let left = round2(amount);
  const out: { invoiceId: string; amount: Decimal }[] = [];
  for (const inv of invoices) {
    if (!left.gt(0)) break;
    const open = round2(inv.open);
    if (!open.gt(0)) continue;
    const take = Decimal.min(open, left);
    out.push({ invoiceId: inv.id, amount: take });
    left = round2(left.minus(take));
  }
  return { allocations: out, unallocated: left };
}

/** Custody balance: advances − approved spends − returns (corrections are already signed by the caller). */
export const custodyBalance = (advances: DecimalLike[], spends: DecimalLike[], returns: DecimalLike[]) =>
  round2(sum(advances).minus(sum(spends)).minus(sum(returns)));

/** Project cash position: collected − spent (2 dp; negative means the company is carrying the client). */
export const cashPosition = (collected: DecimalLike, spent: DecimalLike) => round2(D(collected).minus(D(spent)));

/** True when spent exceeds collected by more than the tolerance (NEGATIVE_POSITION lock rule). */
export const positionBelowTolerance = (position: DecimalLike, tolerance: DecimalLike) =>
  D(position).lt(D(tolerance).neg());

// ───────────── tasks and reports (phase 6) ─────────────

/** A task's done quantity above expected × factor (flags the report for a look, phase 6 Q7). */
export const qtyAboveExpected = (done: DecimalLike, expected: DecimalLike, factor: DecimalLike) =>
  D(done).gt(D(expected).times(D(factor)));

/** A part's share of a total in %, 1 dp (null when the total is not positive). */
export const sharePct = (part: DecimalLike, total: DecimalLike) =>
  D(total).gt(0) ? D(part).div(D(total)).times(100).toDecimalPlaces(1, Decimal.ROUND_HALF_UP) : null;

/** Item progress from accepted done quantities: Σ done ÷ line quantity, capped at 100 %, 1 dp; null without a quantity. */
export const itemProgressPct = (doneQtys: DecimalLike[], lineQty: DecimalLike) => {
  if (!D(lineQty).gt(0)) return null;
  const pct = sum(doneQtys).div(D(lineQty)).times(100).toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
  return pct.gt(100) ? new Decimal(100) : pct;
};

// ───────────── payroll (phase 8) ─────────────

/** Day rate = base salary ÷ the policy's days per month, 4 dp (allowances are not part of it). */
export const dayRate = (base: DecimalLike, daysPerMonth: number) => round4(D(base).div(daysPerMonth));
/**
 * Hourly rate = day rate ÷ scheduled minutes × 60, 4 dp. Multiplied first and divided once: a division in the middle
 * is cut at 34 digits, and what is lost there can turn an exact half (…5) into …4999, which rounds the wrong way.
 */
export const hourlyRate = (rate: DecimalLike, scheduledMinutes: number) =>
  round4(D(rate).times(60).div(scheduledMinutes));
/** Overtime per hour = base ÷ days per month ÷ scheduled minutes × 60 × multiplier, rounded once to 4 dp. */
export const overtimeRate = (
  base: DecimalLike,
  daysPerMonth: number,
  scheduledMinutes: number,
  multiplier: DecimalLike,
) => round4(D(base).times(60).times(D(multiplier)).div(new Decimal(daysPerMonth).times(scheduledMinutes)));
/** One payslip line: qty × rate, rounded per line (totals are sums of rounded lines). */
export const lineAmount = (qty: DecimalLike, rate: DecimalLike) => round2(D(qty).times(D(rate)));
/** A salary for part of a period: the daily share (4 dp) × the days; the whole period is exactly the amount. */
export const prorateLine = (amount: DecimalLike, days: number, periodDays: number) =>
  days >= periodDays
    ? { qty: new Decimal(1), rate: round4(amount), amount: round2(amount) }
    : (() => {
        const rate = round4(D(amount).div(periodDays));
        return { qty: new Decimal(days), rate, amount: lineAmount(new Decimal(days), rate) };
      })();
/** Payslip totals from its lines (earnings, deductions, net = earnings − deductions; net may be negative). */
export const payslipTotals = (lines: { kind: "EARNING" | "DEDUCTION"; amount: DecimalLike }[]) => {
  const earnings = round2(sum(lines.filter((l) => l.kind === "EARNING").map((l) => l.amount)));
  const deductions = round2(sum(lines.filter((l) => l.kind === "DEDUCTION").map((l) => l.amount)));
  return { earnings, deductions, net: round2(earnings.minus(deductions)) };
};

const nf = new Intl.NumberFormat("ar-EG-u-nu-latn", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Formats the exact decimal string (Intl accepts strings), so large totals never lose precision through Number. */
const exact = (d: Decimal, dp: number): Intl.StringNumericLiteral =>
  (d.isZero() ? "0" : d.toFixed(dp)) as Intl.StringNumericLiteral;

export const formatEGP = (x: DecimalLike, opts: { withCurrency?: boolean } = { withCurrency: true }) =>
  `${nf.format(exact(round2(x), 2))}${opts.withCurrency === false ? "" : " ج.م"}`;

const rf = new Intl.NumberFormat("ar-EG-u-nu-latn", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
/** Unit price / rate for display at its column scale (2–4 dp): qty × shown price always matches the line total. */
export const formatRate = (x: DecimalLike) => rf.format(exact(round4(x), 4));

const qf = new Intl.NumberFormat("ar-EG-u-nu-latn", { minimumFractionDigits: 0, maximumFractionDigits: 3 });
/** Quantity for display: rounded to 3 dp, trailing zeros dropped ("1,250.5"). */
export const formatQty = (x: DecimalLike) => qf.format(exact(round3(x), 3));
/** "30%" / "12.5%" (up to 3 dp, trailing zeros dropped). */
export const formatPct = (x: DecimalLike) => `${qf.format(exact(round3(x), 3))}%`;

/** True when the value is negative *after* 2 dp rounding (so "-0.004" is not shown as a red 0.00). */
export const isNegativeMoney = (x: DecimalLike) => {
  const r = round2(x);
  return r.isNegative() && !r.isZero();
};

// zod helpers: money and quantities travel as strings (Arabic digits and separators accepted, then normalised).
// Integer digits are capped to the DB column (Decimal(14,dp)) so oversized input is a 422, never a DB overflow 500.
function decimalString(dp: number, opts: { intDigits: number; signed?: boolean; max?: string; message?: string }) {
  const re = new RegExp(`^${opts.signed ? "-?" : ""}[0-9]{1,${opts.intDigits}}([.][0-9]{1,${dp}})?$`);
  return z
    .string()
    .transform(normalizeNumberInput)
    .superRefine((v, ctx) => {
      if (!re.test(v)) return ctx.addIssue({ code: "custom", message: "رقم غير صحيح" });
      if (opts.max !== undefined && new Decimal(v).gt(opts.max))
        ctx.addIssue({ code: "custom", message: opts.message ?? "رقم غير صحيح" });
    });
}

/** Non-negative amount, Decimal(14,2). */
export const zMoney = decimalString(2, { intDigits: 12 });
/** Amount > 0 (payments, allocations, custody cash and spends), Decimal(14,2). */
export const zMoneyPositive = zMoney.superRefine((v, ctx) => {
  if (/^[0-9]+([.][0-9]+)?$/.test(v) && new Decimal(v).lte(0))
    ctx.addIssue({ code: "custom", message: "AMOUNT_POSITIVE" });
});
/** Signed amount (adjustments, corrections), Decimal(14,2). */
export const zSignedMoney = decimalString(2, { intDigits: 12, signed: true });
/** Unit price / rate, Decimal(14,4). */
export const zRate = decimalString(4, { intDigits: 10 });
/** Non-negative quantity, Decimal(14,3). */
export const zQty = decimalString(3, { intDigits: 11 });
/** A quantity added or taken away, Decimal(14,3). */
export const zSignedQty = decimalString(3, { intDigits: 11, signed: true });
/** Quantity > 0 (lines), Decimal(14,3). */
export const zQtyPositive = zQty.superRefine((v, ctx) => {
  if (/^[0-9]+([.][0-9]+)?$/.test(v) && new Decimal(v).lte(0))
    ctx.addIssue({ code: "custom", message: "QTY_POSITIVE" });
});
/** Percentage 0–100 with up to 3 dp. */
export const zPct = decimalString(3, { intDigits: 3, max: "100", message: "النسبة بين 0 و 100" });
/** BOM quantity per item unit, Decimal(14,6). */
export const zBomQty = decimalString(6, { intDigits: 8 });
/** Signed percentage change for bulk price updates (−90 … +500). */
export const zSignedPct = decimalString(3, { intDigits: 3, signed: true }).superRefine((v, ctx) => {
  if (!/^-?[0-9]{1,3}([.][0-9]{1,3})?$/.test(v)) return; // the format issue is already reported
  const d = new Decimal(v);
  if (d.lt(-90) || d.gt(500)) ctx.addIssue({ code: "custom", message: "PCT_RANGE" });
});
/** Positive factor (unit conversions), Decimal(18,6). */
export const zFactor = decimalString(6, { intDigits: 12 }).superRefine((v, ctx) => {
  if (/^[0-9]+([.][0-9]+)?$/.test(v) && new Decimal(v).lte(0))
    ctx.addIssue({ code: "custom", message: "FACTOR_POSITIVE" });
});
