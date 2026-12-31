import { describe, expect, it } from "vitest";
import fc from "fast-check";
import * as m from "./money";
import {
  bomRollup,
  D,
  estimateTotals,
  lineTotal,
  materialUnitCost,
  round2,
  formatEGP,
  formatQty,
  isNegativeMoney,
  zMoney,
  zPct,
  zQty,
  zSignedMoney,
} from "./money";

describe("money", () => {
  it("rounds line totals half-up to 2 dp", () => {
    expect(lineTotal("3", "10.005").toString()).toBe("30.02"); // 30.015 → 30.02
    expect(lineTotal("1.333", "3").toString()).toBe("4");
  });

  it("material unit cost includes waste", () => {
    // 55 bricks × 5% waste × 2.5 EGP + 0.03 t cement × 0 waste × 4000 EGP
    const c = materialUnitCost([
      { materialId: "brick", qtyPerUnit: "55", wastePct: "5", unitPrice: "2.5" },
      { materialId: "cement", qtyPerUnit: "0.03", wastePct: "0", unitPrice: "4000" },
    ]);
    expect(c.toString()).toBe("264.375"); // 144.375 + 120
  });

  it("applies supervision on the direct cost subtotal, then discount", () => {
    const t = estimateTotals(
      [
        { qty: "100", materialUnitCost: "264.375", laborUnitCost: "80" },
        { qty: "40", materialUnitCost: "0", laborUnitCost: "55.5" },
      ],
      { supervisionPct: "15", discount: "500" },
    );
    expect(t.directCost.toString()).toBe("36657.5"); // 34437.5 + 2220
    expect(t.supervisionAmount.toString()).toBe("5498.63");
    expect(t.grandTotal.toString()).toBe("41656.13");
  });

  it("override unit price wins, client-supplied materials price labour only", () => {
    const t = estimateTotals(
      [
        { qty: "10", materialUnitCost: "100", laborUnitCost: "50", overrideUnitPrice: "140" },
        { qty: "10", materialUnitCost: "100", laborUnitCost: "50", clientSuppliedMaterials: true },
      ],
      { supervisionPct: "0" },
    );
    expect(t.lineTotals.map(String)).toEqual(["1400", "500"]);
  });

  it("grand total equals sum of rounded lines plus rounded supervision (property)", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            q: fc.integer({ min: 1, max: 100000 }),
            m: fc.integer({ min: 0, max: 100000 }),
            l: fc.integer({ min: 0, max: 100000 }),
          }),
          { minLength: 1, maxLength: 30 },
        ),
        fc.integer({ min: 0, max: 30 }),
        (rows, pct) => {
          const lines = rows.map((r) => ({
            qty: D(String(r.q)).div(100),
            materialUnitCost: D(String(r.m)).div(100),
            laborUnitCost: D(String(r.l)).div(100),
          }));
          const t = estimateTotals(lines, { supervisionPct: String(pct) });
          const direct = t.lineTotals.reduce((a, b) => a.plus(b), D("0"));
          return t.grandTotal.eq(round2(direct.plus(round2(direct.times(pct).div(100)))));
        },
      ),
    );
  });

  it("BOM roll-up sums materials across lines with waste", () => {
    const m = bomRollup([
      { qty: "100", components: [{ materialId: "cement", qtyPerUnit: "0.03", wastePct: "5" }] },
      { qty: "50", components: [{ materialId: "cement", qtyPerUnit: "0.02", wastePct: "0" }] },
    ]);
    expect(m.get("cement")?.toString()).toBe("4.15"); // 3.15 + 1
  });
});

describe("formatting", () => {
  it("formats EGP with Latin digits, 2 dp and the Arabic currency label", () => {
    expect(formatEGP("125000")).toBe("125,000.00 ج.م");
    // ar-EG prefixes negatives with U+200E (LRM) so the minus stays attached to the digits inside RTL text.
    expect(formatEGP("-10.005")).toBe("‎-10.01 ج.م");
    expect(formatEGP("99.9", { withCurrency: false })).toBe("99.90");
  });

  it("formats quantities to at most 3 dp", () => {
    expect(formatQty("1250.5")).toBe("1,250.5");
    expect(formatQty("0.12345")).toBe("0.123");
    expect(formatQty("7")).toBe("7");
  });
});

describe("zod money helpers", () => {
  it("heldBack rounds what is kept until hand-over to the piastre", () => {
    expect(m.heldBack("1239.75", "10").toFixed(2)).toBe("123.98");
    expect(m.heldBack("1000", "0").toFixed(2)).toBe("0.00");
    expect(m.heldBack("1000", "12.5").toFixed(2)).toBe("125.00");
  });
  it("zPct returns a validation error (never throws) for garbage", () => {
    for (const v of ["abc", "1,2,3x", "", "-5", "100.0001", "101"]) expect(zPct.safeParse(v).success, v).toBe(false);
    expect(zPct.parse("15")).toBe("15");
    expect(zPct.parse("١٢٫٥")).toBe("12.5");
  });

  it("zMoney / zQty are non-negative and capped to the DB column", () => {
    expect(zMoney.safeParse("-3").success).toBe(false);
    expect(zQty.safeParse("-3").success).toBe(false);
    expect(zMoney.safeParse("1".repeat(13)).success).toBe(false); // Decimal(14,2) holds 12 integer digits
    expect(zMoney.parse("999999999999.99")).toBe("999999999999.99");
    expect(zMoney.safeParse("10.005").success).toBe(false);
    expect(zSignedMoney.parse("-10.50")).toBe("-10.50");
  });

  it("accepts Arabic digits and separators", () => {
    expect(zMoney.parse("١٬٢٥٠٫٥٠")).toBe("1250.50");
    expect(zQty.parse("1,250.125")).toBe("1250.125");
  });

  it("rejects JS numbers at runtime too", () => {
    expect(zMoney.safeParse(12 as unknown as string).success).toBe(false);
  });
});

describe("display helpers", () => {
  it("a value that rounds to zero is not negative and prints without a sign", () => {
    expect(isNegativeMoney("-0.004")).toBe(false);
    expect(isNegativeMoney("-0.005")).toBe(true);
    expect(formatEGP("-0.004")).toBe("0.00 ج.م");
  });

  it("formats large totals exactly (no Number precision loss)", () => {
    expect(formatEGP("999999999999.99", { withCurrency: false })).toBe("999,999,999,999.99");
    expect(formatQty("12345678901.123")).toBe("12,345,678,901.123");
  });
});

describe("client finance and custody (phase 7)", () => {
  it("open amount never goes below zero", () => {
    expect(m.invoiceOpenAmount("1000", "250.50").toFixed(2)).toBe("749.50");
    expect(m.invoiceOpenAmount("1000", "1000").toFixed(2)).toBe("0.00");
    expect(m.invoiceOpenAmount("1000", "1200").toFixed(2)).toBe("0.00");
  });

  it("allocates in the given order, skips settled invoices, keeps the rest as credit", () => {
    const r = m.allocateInOrder("1500", [
      { id: "a", open: "1000" },
      { id: "z", open: "0" },
      { id: "b", open: "300.25" },
      { id: "c", open: "800" },
    ]);
    expect(r.allocations.map((x) => [x.invoiceId, x.amount.toFixed(2)])).toEqual([
      ["a", "1000.00"],
      ["b", "300.25"],
      ["c", "199.75"],
    ]);
    expect(r.unallocated.toFixed(2)).toBe("0.00");
    expect(m.allocateInOrder("100", [{ id: "a", open: "40" }]).unallocated.toFixed(2)).toBe("60.00");
  });

  it("custody balance, cash position and the tolerance rule", () => {
    expect(m.custodyBalance(["5000", "2000"], ["1200.50", "300"], ["500"]).toFixed(2)).toBe("4999.50");
    expect(m.cashPosition("100000", "120500.75").toFixed(2)).toBe("-20500.75");
    expect(m.positionBelowTolerance("-1000", "1000")).toBe(false);
    expect(m.positionBelowTolerance("-1000.01", "1000")).toBe(true);
    expect(m.positionBelowTolerance("-0.01", "0")).toBe(true);
  });
});
