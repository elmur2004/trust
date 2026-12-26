/**
 * Arabic search normalisation: one spelling for the letters people type interchangeably
 * (أ/إ/آ → ا، ة → ه، ى → ي، ؤ → و، ئ → ي), no tashkeel or tatweel, Latin digits, lower-case Latin.
 * Stored in `searchKey` columns (trigram-indexed) and applied to the query the same way.
 */
import { toLatinDigits } from "./digits";

const DIACRITICS = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

export function normalizeArabic(input: string): string {
  return toLatinDigits(input)
    .normalize("NFKC")
    .replace(DIACRITICS, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** searchKey for a row: the normalised parts joined by spaces (nulls skipped). */
export const searchKeyOf = (...parts: (string | null | undefined)[]) =>
  normalizeArabic(parts.filter((p): p is string => !!p && p.trim() !== "").join(" "));

/**
 * A case-insensitive POSIX regex (`~*`) that accepts every common spelling of the (normalised) query. For tables with
 * a `searchKey` column prefer `LIKE` on it; this one searches plain columns.
 */
export function arabicPattern(q: string) {
  const esc = normalizeArabic(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return esc.replace(/ا/g, "[اأإآٱ]").replace(/ه/g, "[هة]").replace(/ي/g, "[يىئ]").replace(/و/g, "[وؤ]");
}

/** Backslash-escapes LIKE's wildcards (Prisma's `contains` does not), so "%" and "_" match themselves. */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
