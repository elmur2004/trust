/**
 * Every formula of money.ts against a second calculator that shares nothing with it: whole numbers only (BigInt),
 * scaled by hand, rounded half-up by hand. Thousands of random cases per formula, so an equation that is wrong for
 * some input shows up as a counter-example.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import * as m from "./money";

// ── the second calculator ──
const P = (dp: number) => 10n ** BigInt(dp);
/** n / d rounded half away from zero (what "half-up" means for money, also for negative amounts). */
const div = (n: bigint, d: bigint) => {
  const neg = n < 0n !== d < 0n;
  const a = n < 0n ? -n : n;
  const b = d < 0n ? -d : d;
  const q = (2n * a + b) / (2n * b);
  return neg ? -q : q;
};
/** whole number scaled by 10^dp → decimal text ("-12.340") */
const txt = (n: bigint, dp: number) => {
  const a = (n < 0n ? -n : n).toString().padStart(dp + 1, "0");
  return `${n < 0n ? "-" : ""}${a.slice(0, a.length - dp)}${dp ? "." + a.slice(a.length - dp) : ""}`;
};
const same = (actual: m.DecimalLike, expected: bigint, dp: number) =>
  expect(m.D(actual).toFixed(dp)).toBe(txt(expected, dp));

// ── inputs: whole numbers at the column scale ──
const qty3 = fc.bigInt({ min: 0n, max: 99_999_999n }); // 3 dp, up to 99,999.999
const price4 = fc.bigInt({ min: 0n, max: 9_999_999_999n }); // 4 dp, up to 999,999.9999
const money2 = fc.bigInt({ min: 0n, max: 99_999_999_999n }); // 2 dp, up to 999,999,999.99
const pct3 = fc.bigInt({ min: 0n, max: 100_000n }); // 3 dp, 0–100
const RUNS = { numRuns: 3000 };

describe("money.ts against a whole-number calculator", () => {
  it("line total = qty × price, half-up to the piastre (also for removed work)", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: -99_999_999n, max: 99_999_999n }), price4, (q, p) => {
        same(m.lineTotal(txt(q, 3), txt(p, 4)), div(q * p, P(5)), 2);
      }),
      RUNS,
    );
  });

  it("the half-piastre always goes up: 0.005 → 0.01, 1.005 → 1.01, 2.675 → 2.68", () => {
    expect(m.lineTotal("1", "0.005").toFixed(2)).toBe("0.01");
    expect(m.lineTotal("1", "1.005").toFixed(2)).toBe("1.01");
    expect(m.lineTotal("1", "2.675").toFixed(2)).toBe("2.68");
    expect(m.lineTotal("3", "0.0049").toFixed(2)).toBe("0.01"); // 0.0147
    expect(m.lineTotal("0.001", "4.9999").toFixed(2)).toBe("0.00"); // 0.0049999
    expect(m.lineTotal("-1", "2.675").toFixed(2)).toBe("-2.68");
  });

  const line = fc.record({
    q: qty3,
    mat: fc.bigInt({ min: 0n, max: 99_999_999n }),
    lab: fc.bigInt({ min: 0n, max: 99_999_999n }),
    over: fc.option(fc.bigInt({ min: 0n, max: 199_999_999n }), { nil: null }),
    client: fc.boolean(),
  });

  it("estimate: lines → direct cost → supervision on it → discount → tax → grand total", () => {
    fc.assert(
      fc.property(
        fc.array(line, { maxLength: 25 }),
        pct3,
        pct3,
        fc.bigInt({ min: 0n, max: 100n }),
        fc.bigInt({ min: 0n, max: 500_000_000n }),
        fc.boolean(),
        (ls, sup, tax, discShare, bought, supervised) => {
          const totals = ls.map((l) => div(l.q * (l.over ?? (l.client ? 0n : l.mat) + l.lab), P(5)));
          const direct = totals.reduce((a, b) => a + b, 0n);
          // what the client buys himself is supervised only when the estimate says so, and never enters the total
          const supervision = div((direct + (supervised ? bought : 0n)) * sup, P(5));
          const discount = ((direct + supervision) * discShare) / 100n; // never above what is charged
          const taxable = direct + supervision - discount;
          const taxAmount = div(taxable * tax, P(5));

          const r = m.estimateTotals(
            ls.map((l) => ({
              qty: txt(l.q, 3),
              materialUnitCost: txt(l.mat, 4),
              laborUnitCost: txt(l.lab, 4),
              overrideUnitPrice: l.over === null ? null : txt(l.over, 4),
              clientSuppliedMaterials: l.client,
            })),
            {
              supervisionPct: txt(sup, 3),
              discount: txt(discount, 2),
              taxPct: txt(tax, 3),
              clientMaterials: txt(bought, 2),
              superviseClientMaterials: supervised,
            },
          );
          r.lineTotals.forEach((t, i) => same(t, totals[i]!, 2));
          same(r.directCost, direct, 2);
          same(r.supervisionAmount, supervision, 2);
          same(r.taxAmount, taxAmount, 2);
          same(r.grandTotal, taxable + taxAmount, 2);
          // the two halves of the split are the direct cost, to the piastre, and neither is negative
          same(r.subtotalMaterials.plus(r.subtotalLabor), direct, 2);
          expect(r.subtotalMaterials.isNegative() || r.subtotalLabor.isNegative()).toBe(false);
        },
      ),
      RUNS,
    );
  });

  it("a line whose materials come from the client charges labour only", () => {
    fc.assert(
      fc.property(line, (l) => {
        const r = m.lineUnitPrice({
          qty: txt(l.q, 3),
          materialUnitCost: txt(l.mat, 4),
          laborUnitCost: txt(l.lab, 4),
          clientSuppliedMaterials: true,
        });
        same(r, l.lab, 4);
      }),
      RUNS,
    );
  });

  const component = fc.record({
    per: fc.bigInt({ min: 0n, max: 99_999_999n }), // 6 dp
    waste: fc.bigInt({ min: 0n, max: 100_000n }), // 3 dp %
    price: fc.bigInt({ min: 0n, max: 99_999_999n }), // 4 dp
  });

  it("BOM: qty = line qty × per unit × (1 + waste %), cost = that × price; unit cost = Σ over the materials", () => {
    fc.assert(
      fc.property(qty3, fc.array(component, { minLength: 1, maxLength: 8 }), (q, cs) => {
        // q(3) × per(6) × (100000 + waste)(5) → scale 14; × price(4) → scale 18
        for (const c of cs) {
          const raw = q * c.per * (100_000n + c.waste);
          const r = m.componentLine(txt(q, 3), {
            qtyPerUnit: txt(c.per, 6),
            wastePct: txt(c.waste, 3),
            unitPrice: txt(c.price, 4),
          });
          same(r.totalQty, div(raw, P(11)), 3);
          same(r.totalCost, div(raw * c.price, P(16)), 2);
        }
        const unit = cs.reduce((a, c) => a + c.per * (100_000n + c.waste) * c.price, 0n); // scale 6+5+4 = 15
        same(
          m.materialUnitCost(
            cs.map((c, i) => ({
              materialId: String(i),
              qtyPerUnit: txt(c.per, 6),
              wastePct: txt(c.waste, 3),
              unitPrice: txt(c.price, 4),
            })),
          ),
          div(unit, P(11)),
          4,
        );
        const roll = m.bomRollup([
          {
            qty: txt(q, 3),
            components: cs.map((c) => ({ materialId: "same", qtyPerUnit: txt(c.per, 6), wastePct: txt(c.waste, 3) })),
          },
        ]);
        same(
          roll.get("same")!,
          div(
            cs.reduce((a, c) => a + q * c.per * (100_000n + c.waste), 0n),
            P(11),
          ),
          3,
        );
      }),
      RUNS,
    );
  });

  it("quotation and invoice: Σ rounded lines − discount; a discount above the subtotal is refused", () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(qty3, price4), { minLength: 1, maxLength: 20 }),
        fc.bigInt({ min: 0n, max: 120n }),
        (ls, share) => {
          const subtotal = ls.reduce((a, [q, p]) => a + div(q * p, P(5)), 0n);
          const discount = (subtotal * share) / 100n + (share > 100n ? 1n : 0n);
          const run = () =>
            m.quotationTotals(
              ls.map(([q, p]) => ({ qty: txt(q, 3), unitPrice: txt(p, 4) })),
              txt(discount, 2),
            );
          if (discount > subtotal) return void expect(run).toThrow("DISCOUNT_TOO_LARGE");
          const r = run();
          same(r.subtotal, subtotal, 2);
          same(r.total, subtotal - discount, 2);
          expect(r.total.isNegative()).toBe(false);
        },
      ),
      RUNS,
    );
  });

  it("change order: Σ (qty delta × price) + supervision on it; removed work mirrors added work exactly", () => {
    const delta = fc.bigInt({ min: -99_999_999n, max: 99_999_999n });
    fc.assert(
      fc.property(fc.array(fc.tuple(delta, price4), { minLength: 1, maxLength: 12 }), pct3, (ls, sup) => {
        const subtotal = ls.reduce((a, [q, p]) => a + div(q * p, P(5)), 0n);
        const supervision = div(subtotal * sup, P(5));
        const r = m.changeOrderTotals(
          ls.map(([q, p]) => ({ qtyDelta: txt(q, 3), unitPrice: txt(p, 4) })),
          txt(sup, 3),
        );
        same(r.subtotal, subtotal, 2);
        same(r.supervisionAmount, supervision, 2);
        same(r.total, subtotal + supervision, 2);
        const back = m.changeOrderTotals(
          ls.map(([q, p]) => ({ qtyDelta: txt(-q, 3), unitPrice: txt(p, 4) })),
          txt(sup, 3),
        );
        same(back.total, -(subtotal + supervision), 2); // add then remove the same work → contract unchanged
      }),
      RUNS,
    );
  });

  it("payment terms: the shares are each % of the total and add up to it exactly", () => {
    const pcts = fc.array(fc.bigInt({ min: 1_000n, max: 100_000n }), { minLength: 1, maxLength: 8 }).map((xs) => {
      // scale the random weights to percentages (3 dp) that add up to exactly 100
      const total = xs.reduce((a, b) => a + b, 0n);
      const out = xs.map((x) => (x * 100_000n) / total);
      out[out.length - 1] = 100_000n - out.slice(0, -1).reduce((a, b) => a + b, 0n);
      return out;
    });
    fc.assert(
      fc.property(money2, pcts, (total, ps) => {
        expect(m.percentsSumTo100(ps.map((p) => txt(p, 3)))).toBe(true);
        const shares = m.splitByPercents(
          txt(total, 2),
          ps.map((p) => txt(p, 3)),
        );
        same(m.sum(shares), total, 2);
        // each share is its % of the total, give or take the piastres of rounding it may carry for the others
        shares.forEach((share, k) => {
          const off = BigInt(share.times(100).toFixed(0)) - div(total * ps[k]!, P(5));
          expect(off <= BigInt(ps.length) && off >= -BigInt(ps.length)).toBe(true);
          expect(share.isNegative()).toBe(false);
        });
        // on any amount worth invoicing, only the last share carries rounding
        if (total >= 10_000n) shares.slice(0, -1).forEach((x, k) => same(x, div(total * ps[k]!, P(5)), 2));
      }),
      RUNS,
    );
  });

  it("a payment over invoices in order: nothing lost, nothing above what is open, no skipping", () => {
    fc.assert(
      fc.property(money2, fc.array(money2, { maxLength: 10 }), (amount, opens) => {
        const r = m.allocateInOrder(
          txt(amount, 2),
          opens.map((o, i) => ({ id: String(i), open: txt(o, 2) })),
        );
        let left = amount;
        const expected: [string, bigint][] = [];
        opens.forEach((o, i) => {
          const take = o < left ? o : left;
          if (take > 0n) expected.push([String(i), take]);
          left -= take;
        });
        expect(r.allocations.map((a) => [a.invoiceId, a.amount.toFixed(2)])).toEqual(
          expected.map(([id, a]) => [id, txt(a, 2)]),
        );
        same(r.unallocated, left, 2);
        same(m.sum(r.allocations.map((a) => a.amount)).plus(r.unallocated), amount, 2);
      }),
      RUNS,
    );
  });

  it("invoice open amount = total − paid, never below zero; custody = advances − spends − returns", () => {
    fc.assert(
      fc.property(
        money2,
        money2,
        fc.array(money2, { maxLength: 6 }),
        fc.array(money2, { maxLength: 6 }),
        fc.array(money2, { maxLength: 6 }),
        (t, p, a, s, r) => {
          same(m.invoiceOpenAmount(txt(t, 2), txt(p, 2)), t > p ? t - p : 0n, 2);
          const sum = (xs: bigint[]) => xs.reduce((x, y) => x + y, 0n);
          same(
            m.custodyBalance(
              a.map((x) => txt(x, 2)),
              s.map((x) => txt(x, 2)),
              r.map((x) => txt(x, 2)),
            ),
            sum(a) - sum(s) - sum(r),
            2,
          );
          same(m.cashPosition(txt(t, 2), txt(p, 2)), t - p, 2);
          expect(m.positionBelowTolerance(txt(t - p, 2), txt(sum(a), 2))).toBe(t - p < -sum(a));
        },
      ),
      RUNS,
    );
  });

  it("stock: weighted average, value leaving at the average, and nothing left behind when the store empties", () => {
    fc.assert(
      fc.property(
        money2,
        fc.bigInt({ min: 1n, max: 99_999_999n }),
        fc.bigInt({ min: 1n, max: 99_999_999n }),
        (value, onHand, out) => {
          same(m.weightedUnitCost(txt(value, 2), txt(onHand, 3)), div(value * P(5), onHand), 4);
          const leaving = m.outflowValue(txt(out, 3), txt(onHand, 3), txt(value, 2));
          same(leaving, out >= onHand ? value : div(value * out, onHand), 2);
          expect(leaving.lte(txt(value, 2))).toBe(true);
          const after = out >= onHand ? 0n : onHand - out;
          const rest = m.nextStockValue(txt(value, 2), leaving.neg(), txt(after, 3));
          // what left + what stayed = what was there, unless the store is empty (then all of it left)
          same(leaving.plus(rest), value, 2);
          same(m.valueAtAverage(txt(out, 3), txt(onHand, 3), txt(value, 2)), div(value * out, onHand), 2);
        },
      ),
      RUNS,
    );
    expect(m.weightedUnitCost("10", "0").toFixed(4)).toBe("0.0000");
    expect(m.valueAtAverage("5", "0", "0").toFixed(2)).toBe("0.00");
  });

  it("over plan: only the part above the plan, never more than this delivery; no plan → all of it", () => {
    fc.assert(
      fc.property(qty3, qty3, fc.option(qty3, { nil: null }), (received, q, plan) => {
        const over = plan === null ? q : received + q - plan;
        const expected = over <= 0n ? 0n : over < q ? over : q;
        same(
          m.overPlanQty({
            netReceived: txt(received, 3),
            qtyBase: txt(q, 3),
            revisedQty: plan === null ? null : txt(plan, 3),
          }),
          expected,
          3,
        );
        const p = m.planProgress({ revisedQty: plan === null ? null : txt(plan, 3), netReceived: txt(received, 3) });
        same(p.variance, received - (plan ?? 0n), 3);
        same(p.remaining, received < (plan ?? 0n) ? (plan ?? 0n) - received : 0n, 3);
      }),
      RUNS,
    );
  });

  it("unit conversions and price changes", () => {
    fc.assert(
      fc.property(
        qty3,
        fc.bigInt({ min: 1n, max: 999_999_999n }),
        price4,
        fc.bigInt({ min: -90_000n, max: 500_000n }),
        (q, factor, price, pct) => {
          same(m.toBaseQty(txt(q, 3), txt(factor, 6)), div(q * factor, P(6)), 3);
          same(m.perBaseUnit(txt(price, 4), txt(factor, 6)), div(price * P(6), factor), 4);
          same(m.applyPctChange(txt(price, 4), txt(pct, 3)), div(price * (100_000n + pct), P(5)), 4);
          same(m.movementCost(txt(q, 3), txt(price, 4)), div(q * price, P(5)), 2);
          same(m.costAt(txt(q, 3), txt(price, 4)), div(q * price, P(5)), 2);
        },
      ),
      RUNS,
    );
  });

  it("payroll: day rate, hourly and overtime rates, payslip lines and totals", () => {
    const base = fc.bigInt({ min: 0n, max: 99_999_999n }); // 2 dp, up to 999,999.99
    fc.assert(
      fc.property(
        base,
        fc.integer({ min: 1, max: 31 }),
        fc.integer({ min: 60, max: 720 }),
        fc.bigInt({ min: 100n, max: 300n }),
        qty3,
        (b, days, minutes, mult, q) => {
          const dayRate = div(b * P(2), BigInt(days)); // 4 dp
          same(m.dayRate(txt(b, 2), days), dayRate, 4);
          same(m.hourlyRate(txt(dayRate, 4), minutes), div(dayRate * 60n, BigInt(minutes)), 4);
          // base ÷ days ÷ minutes × 60 × multiplier, rounded once: b(2)·60·mult(2) / (days·minutes) at 4 dp
          same(
            m.overtimeRate(txt(b, 2), days, minutes, txt(mult, 2)),
            div(b * 60n * mult, BigInt(days) * BigInt(minutes)),
            4,
          );
          same(m.lineAmount(txt(q, 3), txt(dayRate, 4)), div(q * dayRate, P(5)), 2);
        },
      ),
      RUNS,
    );
  });

  it("payroll: a full month with nothing on it pays the base exactly; part of a month never pays more", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: 99_999_999n }), fc.integer({ min: 28, max: 31 }), (b, period) => {
        const full = m.prorateLine(txt(b, 2), period, period);
        same(full.amount, b, 2);
        same(m.lineAmount(full.qty, full.rate), b, 2); // qty × rate on the payslip is the amount shown
        let before = -1n;
        for (let d = 0; d < period; d++) {
          const part = m.prorateLine(txt(b, 2), d, period);
          const rate = div(b * P(2), BigInt(period));
          same(part.rate, rate, 4);
          same(part.amount, div(BigInt(d) * rate, P(2)), 2);
          const cents = BigInt(part.amount.times(100).toFixed(0));
          expect(cents <= b && cents >= before).toBe(true);
          before = cents;
        }
      }),
      { numRuns: 500 },
    );
  });

  it("payslip: earnings − deductions = net, to the piastre", () => {
    const l = fc.record({ kind: fc.constantFrom("EARNING" as const, "DEDUCTION" as const), amount: money2 });
    fc.assert(
      fc.property(fc.array(l, { maxLength: 30 }), (ls) => {
        const e = ls.filter((x) => x.kind === "EARNING").reduce((a, x) => a + x.amount, 0n);
        const d = ls.filter((x) => x.kind === "DEDUCTION").reduce((a, x) => a + x.amount, 0n);
        const r = m.payslipTotals(ls.map((x) => ({ kind: x.kind, amount: txt(x.amount, 2) })));
        same(r.earnings, e, 2);
        same(r.deductions, d, 2);
        same(r.net, e - d, 2);
      }),
      RUNS,
    );
  });

  it("margin: revenue without tax − computed cost; percentage on the revenue", () => {
    fc.assert(
      fc.property(fc.array(line, { minLength: 1, maxLength: 15 }), pct3, pct3, (ls, sup, tax) => {
        const input = ls.map((l) => ({
          qty: txt(l.q, 3),
          materialUnitCost: txt(l.mat, 4),
          laborUnitCost: txt(l.lab, 4),
          overrideUnitPrice: l.over === null ? null : txt(l.over, 4),
          clientSuppliedMaterials: l.client,
        }));
        const t = m.estimateTotals(input, { supervisionPct: txt(sup, 3), taxPct: txt(tax, 3) });
        const cost = ls.reduce((a, l) => a + div(l.q * ((l.client ? 0n : l.mat) + l.lab), P(5)), 0n);
        const revenue = BigInt(t.grandTotal.minus(t.taxAmount).times(100).toFixed(0));
        const r = m.estimateMargin(input, t);
        same(r.cost, cost, 2);
        same(r.margin, revenue - cost, 2);
        same(r.marginPct, revenue === 0n ? 0n : div((revenue - cost) * P(4), revenue), 2);
      }),
      RUNS,
    );
  });

  it("amounts are shown exactly, however large", () => {
    expect(m.formatEGP("999999999999.99")).toBe("999,999,999,999.99 ج.م");
    expect(m.formatEGP("0.005", { withCurrency: false })).toBe("0.01");
    expect(m.formatEGP("-0.004", { withCurrency: false })).toBe("0.00");
    expect(m.formatQty("1250.500")).toBe("1,250.5");
    expect(m.formatRate("12.5")).toBe("12.50");
    expect(m.formatRate("12.3456")).toBe("12.3456");
  });

  it("payment terms: no share is ever negative, also with a 0% term or a tiny total", () => {
    // 100.01 at 50/50/0 used to give 50.01 + 50.01 − 0.01
    for (const [total, pcts] of [
      ["100.01", ["50", "50", "0"]],
      ["0.02", ["25", "25", "25", "25"]],
      ["0.01", ["50", "50"]],
      ["1000.01", ["33.333", "33.333", "33.333", "0.001"]],
    ] as const) {
      const shares = m.splitByPercents(total, [...pcts]);
      expect(m.sum(shares).toFixed(2)).toBe(total);
      expect(shares.map((s) => s.isNegative())).toEqual(shares.map(() => false));
    }
    expect(m.splitByPercents("100.01", ["50", "50", "0"]).map((s) => s.toFixed(2))).toEqual(["50.01", "50.00", "0.00"]);
  });
});
