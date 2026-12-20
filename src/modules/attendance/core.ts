/**
 * In-transaction attendance primitives: exceptions (deduplicated by `dedupeKey`, auto-cleared when their cause
 * disappears) and AttendanceDay derivation. No permission checks here — callers do.
 */
import "server-only";
import type { ExceptionKind, Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/lib/db";
import { addDays, asDbDate, cairoTimeToUtc, dateOnly } from "@/lib/time";
import { getSettings } from "@/modules/settings/service";
import { deriveDay, punchProblems, type DayResult } from "./rules";
import { PAYROLL_FROZEN } from "@/modules/payroll/frozen";

export interface ExceptionInput {
  employeeId: string;
  workDate: string;
  kind: ExceptionKind;
  dedupeKey: string;
  severity?: 1 | 2 | 3;
  projectId?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
  detail?: Prisma.InputJsonValue;
}

/** Raises an exception once (same dedupeKey → no-op). Returns true when a new one was created. */
export async function raiseException(tx: Tx, e: ExceptionInput): Promise<boolean> {
  if (e.detail !== undefined) {
    // an OPEN exception keeps its numbers current (e.g. late minutes after a recompute)
    await tx.attendanceException.updateMany({
      where: { dedupeKey: e.dedupeKey, status: "OPEN" },
      data: { detail: e.detail },
    });
  }
  const r = await tx.attendanceException.createMany({
    data: [
      {
        employeeId: e.employeeId,
        workDate: asDbDate(e.workDate),
        kind: e.kind,
        dedupeKey: e.dedupeKey,
        severity: e.severity ?? 1,
        projectId: e.projectId ?? null,
        sourceType: e.sourceType ?? null,
        sourceId: e.sourceId ?? null,
        detail: e.detail,
      },
    ],
    skipDuplicates: true,
  });
  return r.count > 0;
}

/** An OPEN exception whose cause is gone (e.g. a leave record covers the day) closes itself. */
export async function autoClear(tx: Tx, dedupeKey: string, why: string) {
  await tx.attendanceException.updateMany({
    where: { dedupeKey, status: "OPEN" },
    data: { status: "DISMISSED", resolutionKind: "AUTO_CLEARED", resolvedAt: new Date(), resolution: why },
  });
}

/** Locks one employee-day (deriveDay is idempotent but must not interleave with itself). */
export async function lockEmployeeDay(tx: Tx, employeeId: string, workDate: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('attday'), hashtext(${`${employeeId}:${workDate}`}))`;
}

/** Cairo day bounds of a work date (punches stored in UTC). */
const dayBounds = (workDate: string) => ({
  from: cairoTimeToUtc(workDate, "00:00"),
  to: cairoTimeToUtc(addDays(workDate, 1), "00:00"),
});

/**
 * Rebuilds AttendanceDay for one employee and date from sessions, punches, leave records, holidays and the
 * schedule, and keeps the day's exceptions in step (late arrival any time; early leave and absence only when
 * `final`, i.e. once the day is over). Idempotent.
 */
export async function deriveDayInTx(
  tx: Tx,
  employeeId: string,
  workDate: string,
  opts: { final: boolean },
): Promise<DayResult> {
  await lockEmployeeDay(tx, employeeId, workDate);
  const emp = await tx.employee.findUniqueOrThrow({
    where: { id: employeeId },
    select: {
      userId: true,
      hireDate: true,
      endDate: true,
      schedule: { select: { startTime: true, endTime: true, graceMinutes: true, weekendDays: true } },
    },
  });
  // no schedule yet: the company weekend applies (rules.DEFAULT_WEEKEND), no lateness without hours
  const schedule = emp.schedule;
  const date = asDbDate(workDate);
  const { from, to } = dayBounds(workDate);
  // sequential on purpose: inside a transaction every query shares one connection
  const sessions = emp.userId
    ? await tx.attendanceSession.findMany({
        where: { userId: emp.userId, workDate: date },
        select: { checkInAt: true, checkOutAt: true, projectId: true },
      })
    : [];
  const stored = await tx.fingerprintRow.findMany({
    where: { employeeId, punchedAt: { gte: from, lt: to }, isDuplicate: false },
    orderBy: [{ punchedAt: "asc" }, { id: "asc" }],
    select: { punchedAt: true, direction: true },
  });
  // the same punch can arrive in two exports (CSV with seconds, XLSX without): ≤ 2 min apart is one punch
  const punches: typeof stored = [];
  for (const p of stored) {
    const prev = punches.at(-1);
    if (!prev || p.punchedAt.getTime() - prev.punchedAt.getTime() > 2 * 60_000) punches.push(p);
  }
  const leave = await tx.leaveRecord.findFirst({
    where: { employeeId, from: { lte: date }, to: { gte: date } },
    select: { type: true },
  });
  const holiday = await tx.holiday.findUnique({ where: { date }, select: { id: true } });
  const s = await getSettings(tx, ["attendance.travelCapMin", "attendance.travelCountsAsWork"]);
  const r = deriveDay({
    workDate,
    schedule,
    sessions,
    punches: punches.map((p) => ({ at: p.punchedAt, direction: p.direction })),
    leave: (leave?.type as "ANNUAL" | "SICK" | "MISSION" | "UNPAID" | undefined) ?? null,
    holiday: !!holiday,
    travelCapMin: Number(s["attendance.travelCapMin"]),
    travelCountsAsWork: !!s["attendance.travelCountsAsWork"],
  });

  const key = (kind: string) => `${kind}:${employeeId}:${workDate}`;
  // a day inside an approved or locked payroll run is frozen (the DB refuses writes): computed, never stored
  const frozen = await tx.payrollRun.findFirst({
    where: { status: { in: [...PAYROLL_FROZEN] }, periodFrom: { lte: date }, periodTo: { gte: date } },
    select: { id: true },
  });
  if (frozen) return r;
  // outside the employment period nothing is derived (no absences before hiring or after leaving)
  if ((date < emp.hireDate || (emp.endDate && date > emp.endDate)) && sessions.length === 0 && punches.length === 0)
    return r;
  // a leave/mission record excuses lateness and early leave on a day with presence
  const excused = !!leave;
  if (r.lateMinutes > 0 && !excused)
    await raiseException(tx, {
      employeeId,
      workDate,
      kind: "LATE_ARRIVAL",
      dedupeKey: key("LATE_ARRIVAL"),
      detail: { lateMinutes: r.lateMinutes },
    });
  else await autoClear(tx, key("LATE_ARRIVAL"), "مفيش تأخير بعد إعادة الحساب");
  if (opts.final) {
    if (r.earlyLeaveMinutes > 0 && !excused)
      await raiseException(tx, {
        employeeId,
        workDate,
        kind: "EARLY_LEAVE",
        dedupeKey: key("EARLY_LEAVE"),
        detail: { earlyLeaveMinutes: r.earlyLeaveMinutes },
      });
    else await autoClear(tx, key("EARLY_LEAVE"), "مفيش انصراف بدري بعد إعادة الحساب");
    // fingerprint problems come from every stored punch of the day (not one file), and clear themselves
    const problems =
      r.source === "FINGERPRINT"
        ? punchProblems(
            {
              workDate,
              punches: punches.map((p) => ({
                ref: "",
                at: p.punchedAt,
                direction: (p.direction as "IN" | "OUT" | null) ?? null,
              })),
            },
            null,
          )
        : [];
    for (const kind of ["MISSING_IN", "MISSING_OUT", "OUT_WITHOUT_IN"] as const) {
      if (problems.includes(kind) && !excused)
        await raiseException(tx, {
          employeeId,
          workDate,
          kind,
          dedupeKey: key(kind),
          severity: 1,
          sourceType: "FingerprintRow",
        });
      else await autoClear(tx, key(kind), "البصمات اكتملت");
    }
    if (r.status === "ABSENT")
      await raiseException(tx, { employeeId, workDate, kind: "ABSENCE", dedupeKey: key("ABSENCE"), severity: 2 });
    else await autoClear(tx, key("ABSENCE"), "اليوم اتحسب حضور أو إجازة");
  }
  const exceptionsCount = await tx.attendanceException.count({
    where: { employeeId, workDate: date, status: { in: ["OPEN", "CONFIRMED"] } },
  });
  const data = {
    status: r.status,
    firstIn: r.firstIn,
    lastOut: r.lastOut,
    workedMinutes: r.workedMinutes,
    lateMinutes: r.lateMinutes,
    earlyLeaveMinutes: r.earlyLeaveMinutes,
    travelMinutes: r.travelMinutes,
    exceptionsCount,
    source: r.source,
    recomputedAt: new Date(),
  };
  await tx.attendanceDay.upsert({
    where: { employeeId_workDate: { employeeId, workDate: date } },
    create: { employeeId, workDate: date, ...data },
    update: data,
  });
  return r;
}

/** exceptionsCount of the stored day (after a raise or clear outside deriveDay). */
export async function refreshDayCount(tx: Tx, employeeId: string, workDate: string) {
  const n = await tx.attendanceException.count({
    where: { employeeId, workDate: asDbDate(workDate), status: { in: ["OPEN", "CONFIRMED"] } },
  });
  await tx.attendanceDay.updateMany({
    where: { employeeId, workDate: asDbDate(workDate) },
    data: { exceptionsCount: n },
  });
}

/**
 * Raise outside deriveDay: the employee-day lock first (the order deriveDay and decideException use), then the
 * stored day's count follows.
 */
export async function raiseForDay(tx: Tx, e: ExceptionInput) {
  await lockEmployeeDay(tx, e.employeeId, e.workDate);
  const created = await raiseException(tx, e);
  await refreshDayCount(tx, e.employeeId, e.workDate);
  return created;
}

/** Auto-clear outside deriveDay, with the same lock and count refresh. */
export async function clearForDay(tx: Tx, employeeId: string, workDate: string, dedupeKey: string, why: string) {
  await lockEmployeeDay(tx, employeeId, workDate);
  await autoClear(tx, dedupeKey, why);
  await refreshDayCount(tx, employeeId, workDate);
}

/** The employee row of a user (field roles must have one, phase 5 Q5). */
export async function employeeOfUser(tx: Tx, userId: string) {
  return tx.employee.findUnique({
    where: { userId },
    select: { id: true, isActive: true, schedule: { select: { startTime: true, endTime: true } } },
  });
}

export const dateOf = (d: Date) => dateOnly(d);
