/**
 * What a day measures after the schedule end: the one limit on overtime, shared by recording it, approving it and
 * paying it (so a day corrected afterwards pays no more than it now shows). Pure.
 */
import { cairoTimeToUtc } from "@/lib/time";

export interface MeasuredDay {
  workDate: string;
  /** Someone with the app checks out, so overtime without a real check-out cannot be verified. */
  hasUser: boolean;
  scheduleEnd: string | null;
  /** The office's live correction of the day; its departure is the known one. */
  manual: { outAt: Date | null } | null;
  lastOut: Date | null;
  /** The departure was written by the system, or by a manager afterwards. */
  autoClosed: boolean;
}

/** Minutes; "unverified" = no usable departure; null = nothing to measure against, so no limit. */
export function measuredOvertime(d: MeasuredDay): number | "unverified" | null {
  const out = d.manual ? d.manual.outAt : d.lastOut;
  if (d.manual ? !out : d.hasUser && (!out || d.autoClosed)) return "unverified";
  if (!out || !d.scheduleEnd) return null;
  const end = cairoTimeToUtc(d.workDate, d.scheduleEnd);
  return Math.max(0, Math.floor((out.getTime() - end.getTime()) / 60_000));
}
