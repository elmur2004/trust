/** The comparison of two versions: which line became which, and what the client saves (docs: "Comparing versions"). */
import { describe, expect, it } from "vitest";
import { compareVersions, type VersionLine, type VersionSide } from "../compare";
import { estimateTotals, lineTotal } from "@/lib/money";

const line = (key: string, qty: string, unitPrice: string, extra: Partial<VersionLine> = {}): VersionLine => ({
  id: `${key}-${qty}-${unitPrice}`,
  key,
  section: "محارة",
  description: `بند ${key}`,
  unit: "م²",
  qty,
  unitPrice,
  lineTotal: lineTotal(qty, unitPrice),
  basis: null,
  ...extra,
});
const version = (lines: VersionLine[], discount = "0"): VersionSide => {
  const t = estimateTotals(
    lines.map((l) => ({ qty: l.qty, materialUnitCost: "0", laborUnitCost: "0", overrideUnitPrice: l.unitPrice })),
    { supervisionPct: "15", discount },
  );
  return { lines, ...t, discountAmount: discount };
};

describe("comparing versions", () => {
  it("26,000 → 22,000: 4,000 on the works, 600 on the supervision, 4,600 in all", () => {
    const c = compareVersions(
      version([line("a", "100", "250"), line("b", "10", "100")]),
      version([line("a", "90", "240"), line("c", "5", "80")]),
    );
    expect(c.rows.map((r) => [r.change, r.saving.toFixed(2)])).toEqual([
      ["both", "3400.00"],
      ["new", "-400.00"],
      ["removed", "1000.00"],
    ]);
    expect([c.works, c.supervision, c.total].map((x) => x.toFixed(2))).toEqual(["4000.00", "600.00", "4600.00"]);
  });

  it("names what changed: quantity, price or nothing", () => {
    const c = compareVersions(
      version([line("a", "340", "240"), line("b", "6", "4500"), line("c", "1", "10000")]),
      version([line("a", "271", "240"), line("b", "6", "3500"), line("c", "1.000", "10000.00")]),
    );
    expect(c.rows.map((r) => r.change)).toEqual(["qty", "price", "same"]);
    expect(c.works.toFixed(2)).toBe("22560.00");
  });

  it("lines of versions made before the key are paired by their words, once each", () => {
    const old = [
      line("x1", "1", "1500", { description: "نظافة بعد التأسيس" }),
      line("x2", "1", "1500", { description: "نظافة بعد التأسيس" }),
    ];
    const now = [line("y1", "1", "1000", { description: "نظافه بعد التاسيس" })];
    const c = compareVersions(version(old), version(now));
    expect(c.rows.map((r) => r.change)).toEqual(["price", "removed"]);
  });

  it("a bigger discount is a saving, and the parts always add up to the total", () => {
    const c = compareVersions(version([line("a", "3", "333.33")]), version([line("a", "2.5", "333.33")], "50"));
    expect(c.discount.toFixed(2)).toBe("50.00");
    expect(c.works.plus(c.supervision).plus(c.discount).plus(c.tax).toFixed(2)).toBe(c.total.toFixed(2));
  });
});
