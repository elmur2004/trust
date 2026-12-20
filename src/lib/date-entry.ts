/**
 * Reading a date the way people type it. Screens show dd/mm/yyyy everywhere (`dmy` in time.ts); the browser's own date
 * field follows the browser's language instead (12/20/2026 on an English phone), so ours is a text field with a calendar.
 * All values are plain "YYYY-MM-DD" strings: no clock, no time zone.
 */
import { addDays, asDbDate, dateOnly } from "./time";

const LATIN: Record<string, string> = Object.fromEntries(
  ["٠١٢٣٤٥٦٧٨٩", "۰۱۲۳۴۵۶۷۸۹"].flatMap((set) => [...set].map((c, i) => [c, String(i)])),
);

const real = (y: string, m: string, d: string): string | null => {
  if (Number(y) < 1900) return null; // "0026" is a slip, not a year
  const iso = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const at = asDbDate(iso);
  return !Number.isNaN(at.getTime()) && dateOnly(at) === iso ? iso : null; // 31/02 rolls over, so it is not equal
};

/**
 * "20/12/2026", "20-12-2026", "20.12.2026", "20122026", "٢٠/١٢/٢٠٢٦" or a pasted "2026-12-20" → "2026-12-20"; null when
 * it is not a date (yet). `done` (the field was left) also accepts a two-digit year, which is ambiguous while typing:
 * 26 is 2026, 70 to 99 are the 1900s.
 */
export function parseDateEntry(text: string, done = false): string | null {
  const s = text
    .replace(/[٠-٩۰-۹]/g, (c) => LATIN[c]!)
    .replace(/[\u200e\u200f\u061c]/g, "")
    .trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (iso) return real(iso[1]!, iso[2]!, iso[3]!);
  const packed = /^(\d{2})(\d{2})(\d{4})$/.exec(s);
  if (packed) return real(packed[3]!, packed[2]!, packed[1]!);
  const parts = /^(\d{1,2})\s*[/.\-\s]\s*(\d{1,2})\s*[/.\-\s]\s*(\d{4}|\d{2})$/.exec(s);
  if (!parts || (parts[3]!.length === 2 && !done)) return null;
  const year = parts[3]!.length === 2 ? `${Number(parts[3]) < 70 ? 20 : 19}${parts[3]}` : parts[3]!;
  return real(year, parts[2]!, parts[1]!);
}

/** The weeks of a month ("2026-12"), Saturday first as on Egyptian calendars; days outside the month are null. */
export function monthWeeks(month: string): (string | null)[][] {
  const first = `${month}-01`;
  const lead = (asDbDate(first).getUTCDay() + 1) % 7; // Saturday → 0
  const days: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = first; d.startsWith(month); d = addDays(d, 1)) days.push(d);
  while (days.length % 7) days.push(null);
  return Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
}

/** The same day `n` months away, or the last day of a shorter month. */
export function addMonths(ymd: string, n: number): string {
  const at = asDbDate(`${ymd.slice(0, 7)}-01`);
  at.setUTCMonth(at.getUTCMonth() + n);
  const month = dateOnly(at).slice(0, 7);
  const last = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)).getUTCDate();
  return `${month}-${String(Math.min(Number(ymd.slice(8)), last)).padStart(2, "0")}`;
}
