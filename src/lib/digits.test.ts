import { describe, expect, it } from "vitest";
import { normalizeNumberInput } from "./digits";
import { zMoney, zQty, zRate } from "./money";

describe("numbers as people type them", () => {
  it("thousands separators are dropped, Arabic digits and the Arabic decimal mark are read", () => {
    expect(normalizeNumberInput("1,250.5")).toBe("1250.5");
    expect(normalizeNumberInput("1,250,000")).toBe("1250000");
    expect(normalizeNumberInput("١٬٢٥٠٫٥")).toBe("1250.5");
    expect(normalizeNumberInput(" 12 500 ")).toBe("12500");
    expect(zQty.parse("1,250.125")).toBe("1250.125");
    expect(zMoney.parse("12,500")).toBe("12500");
  });

  it("a comma that is not a thousands separator is refused, never read as ten times the amount", () => {
    // "12,5" typed for twelve and a half used to become 125
    for (const v of [
      "12,5",
      "2,5",
      "1,25",
      "0,5",
      ",5",
      "5,",
      "1,2,3",
      "12,34.5",
      "1,2500",
      "0,500",
      "-0,250",
      "00,500",
      "012,500",
    ]) {
      expect(zRate.safeParse(v).success, v).toBe(false);
      expect(zQty.safeParse(v).success, v).toBe(false);
      expect(zMoney.safeParse(v).success, v).toBe(false);
    }
    expect(zRate.safeParse("١٢،٥").success).toBe(false); // the Arabic comma is not a decimal mark either
  });
});
