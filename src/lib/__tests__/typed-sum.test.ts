/** A measurement typed the way it is taken down on site: "3.6+4.2*2". */
import { describe, expect, it } from "vitest";
import { evalSum } from "../typed-sum";

describe("evalSum", () => {
  it.each([
    ["3.6+4.2*2", "12"],
    ["=3.6+4.2*2", "12"], // copied out of a sheet
    ["(3.6+4.2)*2", "15.6"],
    ["٣٫٦+٤٫٢×٢", "12"],
    ["10-2.5-1", "6.5"],
    ["2x3.15", "6.3"],
    ["7.5/2", "3.75"],
    ["10/4/2", "1.25"],
    ["1,250.5+3", "1253.5"],
    [" 2 * ( 1.2 + .8 ) ", "4"],
    ["-2+5", "3"],
    ["2*-1+5", "3"],
  ])("%s = %s", (text, value) => expect(evalSum(text)).toBe(value));

  it("comes to three decimals, as a quantity is written", () => {
    expect(evalSum("0.3335*3")).toBe("1.001");
    expect(evalSum("10/3")).toBe("3.333");
  });

  it.each([
    "",
    "3.6",
    "3.6+",
    "+",
    "(3+4",
    "3+4)",
    "3 4+1",
    "2(3)",
    "12,5+1",
    "طول+3",
    "5/0",
    "3**2",
    "alert(1)+1",
    "()+1",
  ])("%j is not a sum", (text) => expect(evalSum(text)).toBeNull());

  it("refuses a text no one types into a cell", () => {
    expect(evalSum(`1${"+1".repeat(60)}`)).toBeNull();
    expect(evalSum(`${"(".repeat(45)}1+1${")".repeat(45)}`)).toBe("2");
  });
});
