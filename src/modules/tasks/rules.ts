/**
 * Pure task and report rules (docs/modules/07-tasks-daily-reports.md; defaults in docs/plans/phase-6.md).
 * No I/O: services load the facts and call these.
 */
import { hamming } from "@/modules/media/hash";
import { qtyAboveExpected } from "@/lib/money";

export type TaskStatus = "TODO" | "IN_PROGRESS" | "DONE" | "BLOCKED" | "CANCELLED";

/** Allowed moves. DONE can be reopened while the day's report is not reviewed (the DB freezes reviewed days). */
export const TASK_NEXT: Record<TaskStatus, readonly TaskStatus[]> = {
  TODO: ["IN_PROGRESS", "DONE", "BLOCKED", "CANCELLED"],
  IN_PROGRESS: ["DONE", "BLOCKED", "CANCELLED", "TODO"],
  BLOCKED: ["IN_PROGRESS", "DONE", "CANCELLED"],
  DONE: ["IN_PROGRESS"],
  CANCELLED: [],
};

export const canMove = (from: TaskStatus, to: TaskStatus) => TASK_NEXT[from].includes(to);

export type Recurrence = { kind: "DAILY" } | { kind: "WEEKLY"; days: number[] };

/** "DAILY" or "WEEKLY:0,2,4" (0 = Sunday … 6 = Saturday). */
export function parseRecurrence(r: string): Recurrence | null {
  if (r === "DAILY") return { kind: "DAILY" };
  const m = /^WEEKLY:([0-6](?:,[0-6])*)$/.exec(r);
  if (!m) return null;
  return { kind: "WEEKLY", days: [...new Set(m[1]!.split(",").map(Number))].sort() };
}

export const formatRecurrence = (r: Recurrence) => (r.kind === "DAILY" ? "DAILY" : `WEEKLY:${r.days.join(",")}`);

const weekday = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`).getUTCDay();

/** Does a template produce a task on this day? */
export function occursOn(t: { recurrence: string; startsOn: string; endsOn: string | null }, workDate: string) {
  if (workDate < t.startsOn || (t.endsOn && workDate > t.endsOn)) return false;
  const r = parseRecurrence(t.recurrence);
  if (!r) return false;
  return r.kind === "DAILY" || r.days.includes(weekday(workDate));
}

export const REPORT_FLAGS = [
  "INCOMPLETE",
  "BLOCKED_TASK",
  "LATE",
  "ATTENDANCE_FLAG",
  "OVER_QTY",
  "DUPLICATE_PHOTO",
  "PHOTO_OUTSIDE_SESSION",
  "SELF_ADDED_TASK",
] as const;
export type ReportFlag = (typeof REPORT_FLAGS)[number];

export interface FlagInput {
  status: "SUBMITTED" | "INCOMPLETE";
  isLate: boolean;
  tasks: { status: TaskStatus; expectedQty: string | null; doneQty: string | null; addedBySelf: boolean }[];
  /** Photos of the report's tasks and the report itself. */
  photos: { pHash: string | null; takenAt: Date | null }[];
  /** pHashes of the author's earlier photos (other days). */
  earlierHashes: string[];
  hammingLimit: number;
  overQtyFactor: string;
  /** The day's sessions at this site; a photo taken outside them (± slack) is flagged. */
  sessions: { from: Date; to: Date | null }[];
  attendanceFlagged: boolean;
}

export type ChecklistItem = { text: string; done: boolean };

/** A task's or template's JSON checklist as typed rows (anything malformed reads as no line). */
export function readChecklist(json: unknown): ChecklistItem[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((x) => {
    const i = x as { text?: unknown; done?: unknown } | null;
    return i && typeof i.text === "string" ? [{ text: i.text, done: i.done === true }] : [];
  });
}

/** The manager's new lines over the old ones: a line with the same words keeps its tick. */
export function mergeChecklist(old: readonly ChecklistItem[], texts: readonly string[]): ChecklistItem[] {
  const left = [...old];
  return texts.map((text) => {
    const k = left.findIndex((x) => x.text === text);
    return { text, done: k >= 0 ? left.splice(k, 1)[0]!.done : false };
  });
}

/** The first day from `from` on which a template produces a task, or null (ended, or nothing within a year). */
export function nextOccurrence(
  t: { recurrence: string; startsOn: string; endsOn: string | null },
  from: string,
): string | null {
  const d = new Date(`${from > t.startsOn ? from : t.startsOn}T00:00:00.000Z`);
  for (let k = 0; k < 370; k++, d.setUTCDate(d.getUTCDate() + 1)) {
    const ymd = d.toISOString().slice(0, 10);
    if (t.endsOn && ymd > t.endsOn) return null;
    if (occursOn(t, ymd)) return ymd;
  }
  return null;
}

const SLACK_MS = 30 * 60_000;

/** Why a report needs a look before the nightly bulk-accept (phase 6 Q7). Ordered, unique. */
export function reportFlags(i: FlagInput): ReportFlag[] {
  const out = new Set<ReportFlag>();
  if (i.status === "INCOMPLETE") out.add("INCOMPLETE");
  if (i.tasks.some((t) => t.status === "BLOCKED")) out.add("BLOCKED_TASK");
  if (i.isLate) out.add("LATE");
  if (i.attendanceFlagged) out.add("ATTENDANCE_FLAG");
  if (
    i.tasks.some(
      (t) =>
        t.status === "DONE" &&
        t.doneQty &&
        t.expectedQty &&
        qtyAboveExpected(t.doneQty, t.expectedQty, i.overQtyFactor),
    )
  )
    out.add("OVER_QTY");
  const hashes = i.photos.map((p) => p.pHash).filter((h): h is string => !!h);
  if (hashes.some((h) => i.earlierHashes.some((e) => hamming(e, h) <= i.hammingLimit))) out.add("DUPLICATE_PHOTO");
  if (
    i.sessions.length > 0 &&
    i.photos.some(
      (p) =>
        p.takenAt &&
        !i.sessions.some(
          (s) =>
            p.takenAt!.getTime() >= s.from.getTime() - SLACK_MS &&
            p.takenAt!.getTime() <= (s.to ?? new Date()).getTime() + SLACK_MS,
        ),
    )
  )
    out.add("PHOTO_OUTSIDE_SESSION");
  if (i.tasks.some((t) => t.addedBySelf)) out.add("SELF_ADDED_TASK");
  return REPORT_FLAGS.filter((f) => out.has(f));
}

/** Only a running or planned site takes new or changed tasks; cancelling and stopping a template stay open. */
export const takesTasks = (projectStatus: string) => projectStatus === "ACTIVE" || projectStatus === "PLANNED";
