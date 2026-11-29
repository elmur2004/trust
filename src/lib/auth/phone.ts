/** Egyptian mobile numbers: the second login identifier. Stored as 01XXXXXXXXX (11 digits). */

export { toLatinDigits } from "@/lib/digits";
import { toLatinDigits } from "@/lib/digits";

/** Returns 01XXXXXXXXX for a valid Egyptian mobile (010/011/012/015), else null. Accepts +20 / 0020 / 20 prefixes. */
export function normalizeEgyptPhone(input: string): string | null {
  let s = toLatinDigits(input.trim()).replace(/[\s\-().‏‎]/g, "");
  if (s.startsWith("+20")) s = "0" + s.slice(3);
  else if (s.startsWith("0020")) s = "0" + s.slice(4);
  else if (/^20\d{10}$/.test(s)) s = "0" + s.slice(2);
  else if (/^1[0125]\d{8}$/.test(s)) s = "0" + s;
  return /^01[0125]\d{8}$/.test(s) ? s : null;
}

export const looksLikePhone = (input: string) =>
  normalizeEgyptPhone(input) !== null;
