/** Digit normalisation shared by money inputs and phone numbers (Arabic-first UI: users type ٠-٩). */
const ARABIC_INDIC = /[\u0660-\u0669]/g; // ٠-٩
const EXTENDED_ARABIC_INDIC = /[\u06F0-\u06F9]/g; // ۰-۹ (Persian keyboards)

export function toLatinDigits(input: string): string {
  return input
    .replace(ARABIC_INDIC, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(EXTENDED_ARABIC_INDIC, (d) => String(d.charCodeAt(0) - 0x06f0));
}

const GROUPED = /^[+-]?[1-9]\d{0,2}(?:[,\u066C]\d{3})+(?:\.\d*)?%?$/;

/**
 * "١٬٢٥٠٫٥" / "1,250.5" → "1250.5": Latin digits, Arabic decimal mark → ".", thousands separators removed.
 * A comma is a thousands separator only where it splits whole groups of three. Anything else ("12,5" typed for
 * twelve and a half) is left as typed, so the number check refuses it instead of reading ten times the amount.
 */
export function normalizeNumberInput(input: string): string {
  const s = toLatinDigits(input.trim())
    .replace(/\u066B/g, ".")
    .replace(/[\s\u200e\u200f]/g, "");
  return GROUPED.test(s) ? s.replace(/[,\u066C]/g, "") : s;
}
