import { describe, expect, it } from "vitest";
import { normalizeEgyptPhone, toLatinDigits } from "./phone";

describe("normalizeEgyptPhone", () => {
  it.each([
    ["01012345678", "01012345678"],
    ["010 1234 5678", "01012345678"],
    ["010-1234-5678", "01012345678"],
    ["+201112345678", "01112345678"],
    ["00201212345678", "01212345678"],
    ["201512345678", "01512345678"],
    ["1012345678", "01012345678"],
    ["٠١٠١٢٣٤٥٦٧٨", "01012345678"],
    ["۰۱۲۱۲۳۴۵۶۷۸", "01212345678"],
    ["‏01012345678", "01012345678"],
  ])("%s → %s", (input, out) => {
    expect(normalizeEgyptPhone(input)).toBe(out);
  });

  it.each([
    "0101234567",
    "010123456789",
    "01312345678",
    "0221234567",
    "amr.ahmed",
    "",
    "+1 202 555 0100",
  ])("rejects %s", (input) => {
    expect(normalizeEgyptPhone(input)).toBeNull();
  });

  it("converts Arabic-Indic digits", () => {
    expect(toLatinDigits("رقم ٤٢")).toBe("رقم 42");
  });
});
