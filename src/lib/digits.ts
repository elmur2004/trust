/** Digit normalisation shared by money inputs and phone numbers (Arabic-first UI: users type ٠-٩). */
const ARABIC_INDIC = /[\u0660-\u0669]/g; // ٠-٩
const EXTENDED_ARABIC_INDIC = /[\u06F0-\u06F9]/g; // ۰-۹ (Persian keyboards)

export function toLatinDigits(input: string): string {
  return input
    .replace(ARABIC_INDIC, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(EXTENDED_ARABIC_INDIC, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** "١٬٢٥٠٫٥" / "1,250.5" → "1250.5": Latin digits, Arabic decimal mark → ".", thousands separators removed. */
export function normalizeNumberInput(input: string): string {
  return toLatinDigits(input.trim())
    .replace(/\u066B/g, ".")
    .replace(/[,\u066C\s\u200e\u200f]/g, "");
}
