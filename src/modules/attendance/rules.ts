/**
 * Pure attendance rules (docs/modules/06-attendance-geofence.md, .claude/skills/geofence-attendance). No DB, no
 * clock: callers pass server time. The client collects GPS samples; these functions decide.
 */
import { impliedSpeedKmh, isJitterSuspect, pickBestSample, withinFence, type GeoSample, type LatLng } from "@/lib/geo";
import { asDbDate, cairoTimeToUtc, workDateOf } from "@/lib/time";

export type Reason =
  // rejections
  | "NO_FRESH_SAMPLE"
  | "POOR_ACCURACY"
  | "OUTSIDE_FENCE"
  // flags (never block)
  | "JITTER_SUSPECT"
  | "SPEED_SUSPECT"
  | "NEW_DEVICE";

export const REJECTIONS: ReadonlySet<Reason> = new Set<Reason>(["NO_FRESH_SAMPLE", "POOR_ACCURACY", "OUTSIDE_FENCE"]);

export interface CheckInput {
  samples: GeoSample[];
  site: LatLng;
  radiusM: number;
  serverNowMs: number;
  maxAccuracyM: number;
  /** Previous accepted position of this user (last check-in/out or ping), for the speed check. */
  previous?: (LatLng & { at: number }) | null;
  knownDevice: boolean;
}

export interface CheckOutcome {
  result: "PASSED" | "REJECTED" | "FLAGGED";
  reasons: Reason[];
  best: GeoSample | null;
  distanceM: number | null;
  allowedM: number | null;
  /** Metres outside the allowed distance (for "أنت بره نطاق الموقع بـ X متر"). */
  outsideByM: number | null;
}

/** Server-side geofence decision: freshness → accuracy → distance reject; jitter/speed/device only flag. */
export function evaluateCheck(i: CheckInput): CheckOutcome {
  const reasons: Reason[] = [];
  const best = pickBestSample(i.samples, i.serverNowMs);
  if (!best)
    return {
      result: "REJECTED",
      reasons: ["NO_FRESH_SAMPLE"],
      best: null,
      distanceM: null,
      allowedM: null,
      outsideByM: null,
    };
  if (best.accuracy > i.maxAccuracyM) reasons.push("POOR_ACCURACY");
  const fence = withinFence(best, i.site, i.radiusM);
  if (!fence.inside) reasons.push("OUTSIDE_FENCE");
  if (isJitterSuspect(i.samples)) reasons.push("JITTER_SUSPECT");
  if (i.previous) {
    const speed = impliedSpeedKmh(i.previous, { lat: best.lat, lng: best.lng, at: i.serverNowMs });
    // the same spot twice within a second is not a speed problem
    if (Number.isFinite(speed) && speed > 150) reasons.push("SPEED_SUSPECT");
  }
  if (!i.knownDevice) reasons.push("NEW_DEVICE");
  const rejected = reasons.some((r) => REJECTIONS.has(r));
  return {
    result: rejected ? "REJECTED" : reasons.length ? "FLAGGED" : "PASSED",
    reasons,
    best,
    distanceM: Math.round(fence.distanceM * 100) / 100,
    allowedM: Math.round(fence.allowedM * 100) / 100,
    // rounded up to 10 m: enough for the person, too coarse to trilaterate the site
    outsideByM: fence.inside ? null : Math.ceil((fence.distanceM - fence.allowedM) / 10) * 10,
  };
}

/** Plain-shape validation of device samples (the zod schema bounds the numbers; this keeps them coherent). */
export function sanitizeSamples(samples: GeoSample[]): GeoSample[] {
  return samples.filter(
    (s) =>
      Number.isFinite(s.lat) &&
      Number.isFinite(s.lng) &&
      Number.isFinite(s.accuracy) &&
      Number.isFinite(s.timestamp) &&
      Math.abs(s.lat) <= 90 &&
      Math.abs(s.lng) <= 180 &&
      s.accuracy >= 0,
  );
}

// ───────────────────────── pings ─────────────────────────

/**
 * N random ping times inside the session: between start + 45 min and end − 30 min, at least 60 min apart.
 * Fewer when the window is short. `rand` returns [0, 1) (injected for tests).
 */
export function planPings(startMs: number, endMs: number, count: number, rand: () => number = Math.random): number[] {
  const from = startMs + 45 * 60_000;
  const to = endMs - 30 * 60_000;
  const gap = 60 * 60_000;
  if (to <= from || count <= 0) return [];
  const slots = Math.min(count, Math.floor((to - from) / gap) + 1);
  // split the window into `slots` equal parts and pick one time per part, then enforce the gap
  const part = (to - from) / slots;
  const out: number[] = [];
  for (let k = 0; k < slots; k++) {
    const lo = Math.max(from + k * part, (out.at(-1) ?? -Infinity) + gap);
    const hi = from + (k + 1) * part;
    if (lo > hi) continue;
    out.push(Math.round(lo + rand() * (hi - lo)));
  }
  return out;
}

export type PingOutcome = "OK" | "LATE" | "MISSED";

/** Response time rule: ≤ okMin OK, ≤ lateMin LATE, beyond MISSED (counted from the push). */
export function pingStatusFor(
  sentAtMs: number,
  respondedAtMs: number | null,
  okMin: number,
  lateMin: number,
): PingOutcome {
  if (respondedAtMs === null) return "MISSED";
  const min = (respondedAtMs - sentAtMs) / 60_000;
  if (min <= okMin) return "OK";
  if (min <= lateMin) return "LATE";
  return "MISSED";
}

// ───────────────────────── day derivation ─────────────────────────

export interface ScheduleLike {
  startTime: string; // "08:00" Cairo
  endTime: string;
  graceMinutes: number;
  weekendDays: number[]; // 0 = Sunday
}

export interface DayInput {
  workDate: string;
  schedule: ScheduleLike | null;
  sessions: { checkInAt: Date; checkOutAt: Date | null; projectId?: string }[];
  /** Fingerprint punches; with the direction when the device tells it (a lone OUT is a departure, not an arrival). */
  punches: (Date | { at: Date; direction?: string | null })[];
  leave: "ANNUAL" | "SICK" | "MISSION" | "UNPAID" | null;
  holiday: boolean;
  /** Travel between sites: capped, and counted as work when the setting says so (phase 5 Q12). */
  travelCapMin?: number;
  travelCountsAsWork?: boolean;
}

export type DayStatus = "PRESENT" | "LATE" | "ABSENT" | "LEAVE" | "MISSION" | "WEEKEND" | "HOLIDAY" | "INCOMPLETE";

export interface DayResult {
  status: DayStatus;
  firstIn: Date | null;
  lastOut: Date | null;
  workedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  travelMinutes: number;
  source: "FIELD" | "FINGERPRINT" | "MANUAL";
}

/** Day of the week (0 = Sunday) of a "YYYY-MM-DD" business date. */
export const weekdayOf = (workDate: string) => asDbDate(workDate).getUTCDay();

const minutes = (a: Date, b: Date) => Math.max(0, Math.floor((b.getTime() - a.getTime()) / 60_000));

/**
 * AttendanceDay from sessions (field) or punches (fingerprint), leaves, holidays and the schedule. Idempotent.
 * Field sessions win when both exist. Travel = gaps between consecutive sessions of the same day.
 */
export function deriveDay(i: DayInput): DayResult {
  const empty = {
    firstIn: null,
    lastOut: null,
    workedMinutes: 0,
    lateMinutes: 0,
    earlyLeaveMinutes: 0,
    travelMinutes: 0,
  };
  const sessions = [...i.sessions].sort((a, b) => a.checkInAt.getTime() - b.checkInAt.getTime());
  const marked = i.punches
    .map((p) => (p instanceof Date ? { at: p, direction: null } : { at: p.at, direction: p.direction ?? null }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const punches = marked.map((p) => p.at);
  // the only punch of the day says OUT: when the employee arrived is not known
  const onlyOut = marked.length === 1 && marked[0]!.direction === "OUT";
  const source: DayResult["source"] = sessions.length ? "FIELD" : punches.length ? "FINGERPRINT" : "MANUAL";
  const weekend = (i.schedule?.weekendDays ?? DEFAULT_WEEKEND).includes(weekdayOf(i.workDate));

  if (!sessions.length && !punches.length) {
    if (i.leave === "MISSION") return { status: "MISSION", ...empty, source };
    if (i.leave) return { status: "LEAVE", ...empty, source };
    if (i.holiday) return { status: "HOLIDAY", ...empty, source };
    if (weekend) return { status: "WEEKEND", ...empty, source };
    return { status: "ABSENT", ...empty, source };
  }

  let firstIn: Date | null;
  let lastOut: Date | null;
  let worked = 0;
  let travel = 0;
  let incomplete = false;
  if (sessions.length) {
    firstIn = sessions[0]!.checkInAt;
    lastOut = sessions.at(-1)!.checkOutAt;
    for (const [k, s] of sessions.entries()) {
      if (!s.checkOutAt) {
        incomplete = true;
        continue;
      }
      worked += minutes(s.checkInAt, s.checkOutAt);
      const next = sessions[k + 1];
      // travel = the gap between two different sites (a lunch break at the same site is not travel)
      if (next && (!s.projectId || !next.projectId || next.projectId !== s.projectId))
        travel += Math.min(minutes(s.checkOutAt, next.checkInAt), i.travelCapMin ?? Infinity);
    }
    if (i.travelCountsAsWork) worked += travel;
    // an office punch earlier/later than the site sessions counts for arrival/departure
    if (punches.length) {
      if (!onlyOut && punches[0]! < firstIn) firstIn = punches[0]!;
      const lastPunch = punches.at(-1)!;
      if (lastOut && lastPunch > lastOut) lastOut = lastPunch;
    }
  } else {
    firstIn = onlyOut ? null : punches[0]!;
    lastOut = onlyOut ? punches[0]! : punches.length > 1 ? punches.at(-1)! : null;
    if (!firstIn || !lastOut) incomplete = true;
    else worked = minutes(firstIn, lastOut);
  }

  let late = 0;
  let early = 0;
  if (i.schedule && !weekend && !i.holiday) {
    const start = cairoTimeToUtc(i.workDate, i.schedule.startTime);
    const end = cairoTimeToUtc(i.workDate, i.schedule.endTime);
    const lateBy = firstIn ? minutes(start, firstIn) : 0;
    late = lateBy > i.schedule.graceMinutes ? lateBy : 0;
    if (lastOut && lastOut < end) early = minutes(lastOut, end);
  }
  const status: DayStatus = incomplete ? "INCOMPLETE" : late > 0 ? "LATE" : "PRESENT";
  return {
    status,
    firstIn,
    lastOut,
    workedMinutes: worked,
    lateMinutes: late,
    earlyLeaveMinutes: early,
    travelMinutes: travel,
    source,
  };
}

// ───────────────────────── fingerprint ─────────────────────────

export interface Punch {
  ref: string; // device employee id
  at: Date;
  direction: "IN" | "OUT" | null;
}

export type PunchProblem = "MISSING_IN" | "MISSING_OUT" | "OUT_WITHOUT_IN" | "LATE_ARRIVAL" | "EARLY_LEAVE" | "ABSENCE";

/**
 * Groups punches per (ref, Cairo workDate), marks duplicates within 2 minutes (merged, info only), and returns
 * the first in / last out with the problems to show (only problems are shown to HR).
 */
export function normalizePunches(punches: Punch[]) {
  const byKey = new Map<string, Punch[]>();
  for (const p of punches) {
    const key = `${p.ref}|${workDateOf(p.at)}`;
    byKey.set(key, [...(byKey.get(key) ?? []), p]);
  }
  const days: { ref: string; workDate: string; punches: Punch[]; duplicates: Punch[] }[] = [];
  for (const [key, list] of byKey) {
    const [ref, workDate] = key.split("|") as [string, string];
    const sorted = list.sort((a, b) => a.at.getTime() - b.at.getTime());
    const kept: Punch[] = [];
    const duplicates: Punch[] = [];
    for (const p of sorted) {
      const prev = kept.at(-1);
      if (prev && p.at.getTime() - prev.at.getTime() <= 2 * 60_000) duplicates.push(p);
      else kept.push(p);
    }
    days.push({ ref, workDate, punches: kept, duplicates });
  }
  return days.sort((a, b) => a.ref.localeCompare(b.ref) || a.workDate.localeCompare(b.workDate));
}

/** Problems of one normalized day against the schedule. */
export function punchProblems(
  day: { workDate: string; punches: Punch[] },
  schedule: ScheduleLike | null,
): PunchProblem[] {
  const out: PunchProblem[] = [];
  const ps = day.punches;
  if (ps.length === 0) return ["ABSENCE"];
  if (ps.length === 1) out.push(ps[0]!.direction === "OUT" ? "MISSING_IN" : "MISSING_OUT");
  else if (ps[0]!.direction === "OUT") out.push("OUT_WITHOUT_IN");
  if (schedule) {
    const start = cairoTimeToUtc(day.workDate, schedule.startTime);
    const end = cairoTimeToUtc(day.workDate, schedule.endTime);
    const onlyOut = ps.length === 1 && ps[0]!.direction === "OUT";
    if (!onlyOut && minutes(start, ps[0]!.at) > schedule.graceMinutes) out.push("LATE_ARRIVAL");
    const last = ps.length > 1 || onlyOut ? ps.at(-1)!.at : null;
    if (last && last < end) out.push("EARLY_LEAVE");
  }
  return [...new Set(out)];
}

/** Company weekend when an employee has no schedule yet (Friday, §5 "Weekend / hours"). */
export const DEFAULT_WEEKEND = [5];

/** Working day for the schedule (not weekend, not a holiday, no leave). */
export const isWorkingDay = (workDate: string, schedule: ScheduleLike | null, holiday: boolean, onLeave: boolean) =>
  !holiday && !onLeave && !(schedule?.weekendDays ?? DEFAULT_WEEKEND).includes(weekdayOf(workDate));
