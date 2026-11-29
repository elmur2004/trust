import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  bomDelta,
  bomUnitCosts,
  changeOrderTotals,
  D,
  overPlanQty,
  planPercent,
  planProgress,
  weightedUnitCost,
  ZERO,
} from "@/lib/money";
import {
  applyEffect,
  DIRECTION,
  effectOf,
  emptyBalance,
  MOVEMENT_TYPES,
  NegativeStockError,
  netReceived,
  onHandFromTotals,
  type Balance,
  type BaseType,
} from "../ledger";

const BASE_TYPES = MOVEMENT_TYPES.filter((t) => t !== "REVERSAL") as BaseType[];

describe("stock ledger (pure)", () => {
  it("every type moves exactly one total and on-hand in its direction", () => {
    for (const t of BASE_TYPES) {
      const e = effectOf(t, "2.5");
      expect(e.totalDelta.toFixed(3)).toBe("2.500");
      expect(e.onHandDelta.toFixed(3)).toBe(DIRECTION[t] === 1 ? "2.500" : "-2.500");
    }
  });

  it("a reversal undoes its original exactly", () => {
    for (const t of BASE_TYPES) {
      let b = emptyBalance();
      b = applyEffect(b, effectOf("RECEIPT", "10"));
      const before = b;
      b = applyEffect(b, effectOf(t, "3"));
      b = applyEffect(b, effectOf("REVERSAL", "3", t));
      expect(b.onHand.eq(before.onHand)).toBe(true);
      expect(onHandFromTotals(b).eq(b.onHand)).toBe(true);
    }
  });

  it("refuses to go negative", () => {
    const b = applyEffect(emptyBalance(), effectOf("RECEIPT", "5"));
    expect(() => applyEffect(b, effectOf("ISSUE", "5.001"))).toThrow(NegativeStockError);
    expect(() => applyEffect(emptyBalance(), effectOf("REVERSAL", "1", "RECEIPT"))).toThrow(NegativeStockError);
    expect(() => effectOf("REVERSAL", "1")).toThrow();
  });

  it("property: for any sequence of posted movements, balance == Σ signed posted qty and never < 0", () => {
    const qty = fc.integer({ min: 1, max: 100000 }).map((n) => D(String(n)).div(1000).toFixed(3));
    const step = fc.oneof(
      fc.record({ kind: fc.constant("move" as const), type: fc.constantFrom(...BASE_TYPES), qty }),
      fc.record({ kind: fc.constant("reverse" as const), pick: fc.nat() }),
    );
    fc.assert(
      fc.property(fc.array(step, { maxLength: 60 }), (steps) => {
        let b: Balance = emptyBalance();
        const posted: { type: BaseType; qty: string; reversed: boolean }[] = [];
        let signedSum = ZERO;
        for (const s of steps) {
          try {
            if (s.kind === "move") {
              b = applyEffect(b, effectOf(s.type, s.qty));
              posted.push({ type: s.type, qty: s.qty, reversed: false });
              signedSum = signedSum.plus(D(s.qty).times(DIRECTION[s.type]));
            } else {
              const open = posted.filter((p) => !p.reversed);
              if (open.length === 0) continue;
              const target = open[s.pick % open.length]!;
              b = applyEffect(b, effectOf("REVERSAL", target.qty, target.type));
              target.reversed = true;
              signedSum = signedSum.minus(D(target.qty).times(DIRECTION[target.type]));
            }
          } catch (e) {
            if (!(e instanceof NegativeStockError)) throw e;
          }
          expect(b.onHand.isNegative()).toBe(false);
          expect(b.onHand.eq(signedSum)).toBe(true);
          expect(onHandFromTotals(b).eq(b.onHand)).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe("plan maths", () => {
  it("over-plan quantity is capped at the movement and zero within plan", () => {
    expect(overPlanQty({ netReceived: "60", qtyBase: "30", revisedQty: "100" }).toFixed(3)).toBe("0.000");
    expect(overPlanQty({ netReceived: "90", qtyBase: "12", revisedQty: "100" }).toFixed(3)).toBe("2.000");
    expect(overPlanQty({ netReceived: "120", qtyBase: "5", revisedQty: "100" }).toFixed(3)).toBe("5.000");
    expect(overPlanQty({ netReceived: "0", qtyBase: "7", revisedQty: null }).toFixed(3)).toBe("7.000");
    expect(overPlanQty({ netReceived: "95", qtyBase: "5", revisedQty: "100" }).toFixed(3)).toBe("0.000");
  });

  it("remaining and variance", () => {
    expect(planProgress({ revisedQty: "100", netReceived: "60" })).toEqual({ remaining: D("40"), variance: D("-40") });
    const over = planProgress({ revisedQty: "100", netReceived: "102" });
    expect(over.remaining.toFixed(3)).toBe("0.000");
    expect(over.variance.toFixed(3)).toBe("2.000");
    expect(planPercent("60", "100")!.toFixed(1)).toBe("60.0");
    expect(planPercent("1", "0")).toBeNull();
  });

  it("net received = receipts + transfers in − returns to supplier", () => {
    expect(
      netReceived({ receivedTotal: D("50"), transferredInTotal: D("10"), returnedToSupplierTotal: D("4") }).toFixed(3),
    ).toBe("56.000");
  });

  it("weighted unit cost and BOM unit costs", () => {
    expect(weightedUnitCost("1000", "3").toFixed(4)).toBe("333.3333");
    expect(weightedUnitCost("10", "0").toFixed(4)).toBe("0.0000");
    const costs = bomUnitCosts([
      { qty: "10", components: [{ materialId: "m", qtyPerUnit: "2", wastePct: "0", unitPrice: "5" }] },
      { qty: "10", components: [{ materialId: "m", qtyPerUnit: "2", wastePct: "0", unitPrice: "7" }] },
      {
        qty: "10",
        clientSuppliedMaterials: true,
        components: [{ materialId: "c", qtyPerUnit: "1", wastePct: "0", unitPrice: "9" }],
      },
    ]);
    expect(costs.get("m")!.toFixed(4)).toBe("6.0000");
    expect(costs.get("c")!.toFixed(4)).toBe("0.0000"); // client-supplied: in the plan at cost 0 (Q11)
  });

  it("change-order totals: per line, sum, supervision on the subtotal; negative for removed work", () => {
    const t = changeOrderTotals(
      [
        { qtyDelta: "10", unitPrice: "372.875" },
        { qtyDelta: "-2.5", unitPrice: "100.0049" },
      ],
      "15",
    );
    expect(t.lineTotals.map((x) => x.toFixed(2))).toEqual(["3728.75", "-250.01"]);
    expect(t.subtotal.toFixed(2)).toBe("3478.74");
    expect(t.supervisionAmount.toFixed(2)).toBe("521.81");
    expect(t.total.toFixed(2)).toBe("4000.55");
    const delta = bomDelta([{ qtyDelta: "-4", components: [{ materialId: "m", qtyPerUnit: "55", wastePct: "5" }] }]);
    expect(delta.get("m")!.toFixed(3)).toBe("-231.000");
  });
});
