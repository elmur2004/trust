/** Business time helpers. DB stores UTC; business dates are computed in Africa/Cairo (Egypt observes DST). */
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

export const BUSINESS_TZ = process.env.TZ_BUSINESS ?? "Africa/Cairo";

/** "YYYY-MM-DD" work date in Cairo for an instant. */
export const workDateOf = (instant: Date): string => formatInTimeZone(instant, BUSINESS_TZ, "yyyy-MM-dd");

/** UTC instant for a Cairo wall-clock time on a work date, e.g. ("2026-11-28", "09:00"). */
export const cairoTimeToUtc = (workDate: string, hhmm: string): Date =>
  fromZonedTime(`${workDate}T${hhmm}:00`, BUSINESS_TZ);

/** A `<input type="datetime-local">` value ("2026-12-01T10:00") read as Cairo wall-clock time → ISO UTC. */
export const cairoLocalToIso = (local: string): string =>
  fromZonedTime(local.length === 16 ? `${local}:00` : local, BUSINESS_TZ).toISOString();

/** Minutes late versus schedule start, after grace. */
export function lateMinutes(firstIn: Date, workDate: string, startHHmm: string, graceMin: number): number {
  const start = cairoTimeToUtc(workDate, startHHmm).getTime();
  const late = Math.floor((firstIn.getTime() - start) / 60_000);
  return late > graceMin ? late : 0;
}

/** Today's business date in Cairo ("YYYY-MM-DD"). */
export const todayCairo = (now: Date = new Date()): string => workDateOf(now);

/** An instant as Cairo wall-clock time, HH:mm (24 h, Latin digits). */
export const cairoHm = (instant: Date | string): string =>
  formatInTimeZone(typeof instant === "string" ? new Date(instant) : instant, BUSINESS_TZ, "HH:mm");

/** An instant shown as the Cairo calendar day, dd/mm/yyyy (Latin digits) — never the UTC day of an ISO string. */
export const cairoDmy = (instant: Date | string): string =>
  formatInTimeZone(typeof instant === "string" ? new Date(instant) : instant, BUSINESS_TZ, "dd/MM/yyyy");

/** A DATE column value (Prisma gives midnight UTC) as "YYYY-MM-DD". */
export const dateOnly = (d: Date): string => d.toISOString().slice(0, 10);

/** "YYYY-MM-DD" → Date at UTC midnight, the form Prisma expects for @db.Date columns. */
export const asDbDate = (ymd: string): Date => new Date(`${ymd}T00:00:00.000Z`);

/** Adds whole days to a "YYYY-MM-DD" date. */
export const addDays = (ymd: string, days: number): string => {
  const d = asDbDate(ymd);
  d.setUTCDate(d.getUTCDate() + days);
  return dateOnly(d);
};

/**
 * The one way a date is written on screen: dd/mm/yyyy, as on the office's own papers. Takes a plain work date
 * ("2026-12-19", shown as is) or an instant (shown as its Cairo day). Print it inside `<bdi dir="ltr">`, or use
 * `DateText`, so right-to-left text does not reorder the parts.
 */
export const dmy = (v: Date | string): string =>
  typeof v === "string" && /^\d{4}-\d{2}(-\d{2})?$/.test(v) ? v.split("-").reverse().join("/") : cairoDmy(v);
