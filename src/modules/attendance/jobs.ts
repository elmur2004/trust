/**
 * Worker jobs for attendance (src/lib/jobs/names.ts schedules, Cairo wall clock): auto-close forgotten sessions and
 * finalise the day (absences), the morning reminder and the silent-site board (timed by the morning window).
 */
import "server-only";
import { db, type Tx } from "@/lib/db";
import { sendPush } from "@/lib/push";
import { addDays, asDbDate, cairoTimeToUtc, workDateOf } from "@/lib/time";
import { siteEngineersWhere } from "@/modules/employees/present";
import { notifyRoles } from "@/modules/notifications/service";
import { getSettings } from "@/modules/settings/service";
import { deriveDayInTx, lockEmployeeDay, raiseException, raiseForDay } from "./core";
import { isWorkingDay, morningDue, type ScheduleLike } from "./rules";

const FIELD_ROLES = ["SITE_ENGINEER", "STOREKEEPER"];
/** Days finalised by each nightly run (the day that ended and the two before it). */
export const CATCH_UP_DAYS = 3;

/** 23:59: close every open session of today or earlier (NO_CHECKOUT) and finalise today's field days. */
export async function autoCloseDay(now = new Date()) {
  const set = await getSettings(db, ["attendance.autoCloseAt"]);
  const calendarToday = workDateOf(now);
  // the day that ended: today once its auto-close time passed, else yesterday (a run after midnight)
  const today =
    now >= cairoTimeToUtc(calendarToday, String(set["attendance.autoCloseAt"]))
      ? calendarToday
      : addDays(calendarToday, -1);
  const derived = new Set<string>();
  const open = await db.attendanceSession.findMany({
    where: { checkOutAt: null, workDate: { lte: asDbDate(today) } },
    orderBy: { id: "asc" },
    select: { id: true, userId: true, projectId: true, workDate: true, checkInAt: true },
  });
  let closed = 0;
  for (const s of open) {
    const workDate = s.workDate.toISOString().slice(0, 10);
    const closeAt = cairoTimeToUtc(workDate, String(set["attendance.autoCloseAt"]));
    if (workDate === today && now < closeAt) continue; // run early: leave today's sessions open
    await db.$transaction(async (tx) => {
      const n = await tx.attendanceSession.updateMany({
        where: { id: s.id, checkOutAt: null },
        data: { checkOutAt: closeAt > s.checkInAt ? closeAt : s.checkInAt, autoClosed: true },
      });
      if (n.count === 0) return;
      closed += 1;
      await tx.locationPing.updateMany({
        where: { sessionId: s.id, status: { in: ["SCHEDULED", "SENT"] } },
        data: { status: "CANCELLED" },
      });
      const emp = await tx.employee.findUnique({ where: { userId: s.userId }, select: { id: true } });
      if (!emp) return;
      await lockEmployeeDay(tx, emp.id, workDate);
      await raiseException(tx, {
        employeeId: emp.id,
        workDate,
        kind: "NO_CHECKOUT",
        dedupeKey: `NO_CHECKOUT:${s.id}`,
        severity: 2,
        projectId: s.projectId,
        sourceType: "AttendanceSession",
        sourceId: s.id,
      });
      await deriveDayInTx(tx, emp.id, workDate, { final: true });
      derived.add(`${emp.id}:${workDate}`);
    });
  }
  // finalise the field days that ended (absence on a working day, early leave). The window reaches back
  // CATCH_UP_DAYS so a night the worker was down is still finalised; deriving is idempotent.
  const employees = await db.employee.findMany({
    where: { isActive: true, user: { role: { in: FIELD_ROLES }, banned: false } },
    orderBy: { id: "asc" },
    select: { id: true },
  });
  const window = Array.from({ length: CATCH_UP_DAYS }, (_, k) => addDays(today, k - CATCH_UP_DAYS + 1));
  for (const e of employees)
    for (const d of window)
      if (!derived.has(`${e.id}:${d}`)) await db.$transaction((tx) => deriveDayInTx(tx, e.id, d, { final: true }));
  return { closed, days: employees.length };
}

async function activeSitesWithoutStatus(tx: Tx, workDate: string) {
  return tx.project.findMany({
    where: { status: "ACTIVE", morningStatuses: { none: { workDate: asDbDate(workDate) } } },
    select: {
      id: true,
      code: true,
      name: true,
      members: {
        where: siteEngineersWhere(workDate),
        select: { userId: true, user: { select: { employee: { select: { id: true, schedule: true } } } } },
      },
    },
  });
}

/** Who has nothing to report: everyone on a company holiday, else those on leave or a mission that day. */
async function daysOff(tx: Tx, workDate: string) {
  const date = asDbDate(workDate);
  const [holiday, leaves] = [
    await tx.holiday.findUnique({ where: { date }, select: { id: true } }),
    await tx.leaveRecord.findMany({ where: { from: { lte: date }, to: { gte: date } }, select: { employeeId: true } }),
  ];
  const away = new Set(leaves.map((l) => l.employeeId));
  return {
    holiday: !!holiday,
    expected: (e: { id: string; schedule: ScheduleLike | null }) =>
      isWorkingDay(workDate, e.schedule, !!holiday, away.has(e.id)),
  };
}

async function dueNow(now: Date) {
  const s = await getSettings(db, ["attendance.morningWindow"]);
  return morningDue(now, s["attendance.morningWindow"] as { from: string; to: string });
}

/**
 * Both morning jobs run every five minutes. What was already sent for a day is read from the notification rows it left
 * (`data.workDate`), under a lock per job, so two runs at once, or a restart, send it once.
 */
async function lockJob(tx: Tx, job: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${job}))`;
}
const forDay = (type: string, workDate: string) => ({ type, data: { path: ["workDate"], equals: workDate } });

const REMINDER = "attendance.morning-reminder";
const BOARD = "attendance.morning-board";

/** Before the window opens: remind the site engineers who are working today to post the morning status. */
export async function morningReminder(now = new Date()) {
  const { workDate, reminder } = await dueNow(now);
  if (!reminder) return { sites: 0, sent: 0 };
  const { sites, todo } = await db.$transaction(async (tx) => {
    await lockJob(tx, REMINDER);
    const off = await daysOff(tx, workDate);
    if (off.holiday) return { sites: 0, todo: [] };
    const silent = await activeSitesWithoutStatus(tx, workDate);
    const told = await tx.notification.findMany({
      where: forDay(REMINDER, workDate),
      select: { userId: true, data: true },
    });
    const done = new Set(told.map((n) => `${n.userId}|${(n.data as { projectId: string }).projectId}`));
    const todo = silent.flatMap((s) =>
      s.members
        .filter((m) => !m.user.employee || off.expected(m.user.employee))
        .filter((m) => !done.has(`${m.userId}|${s.id}`))
        .map((m) => ({ userId: m.userId, projectId: s.id, title: "صباح الخير — ابعت حالة الموقع", body: s.name })),
    );
    // the bell row is the record that it was sent; `pushedAt` keeps the push worker from sending it a second time
    await tx.notification.createMany({
      data: todo.map(({ projectId, ...n }) => ({
        ...n,
        type: REMINDER,
        url: "/field/morning",
        data: { workDate, projectId },
        pushedAt: new Date(),
      })),
    });
    return { sites: silent.length, todo };
  });
  let sent = 0;
  for (const n of todo)
    sent += await sendPush(n.userId, {
      title: n.title,
      body: n.body,
      url: "/field/morning",
      tag: `morning:${n.projectId}`,
    });
  return { sites, sent };
}

/** After the window closes: silent sites get a SILENT_SITE exception per engineer; managers get the board. */
export async function morningBoard(now = new Date()) {
  const { workDate, board } = await dueNow(now);
  if (!board) return { silent: 0 };
  return db.$transaction(async (tx) => {
    await lockJob(tx, BOARD);
    if (await tx.notification.findFirst({ where: forDay(BOARD, workDate), select: { id: true } })) return { silent: 0 };
    // nobody is expected to report on a company holiday, or while on leave or a mission
    const off = await daysOff(tx, workDate);
    if (off.holiday) return { silent: 0 };
    // a site whose engineers have all left is still silent for the managers, with nobody to flag
    const silent = await activeSitesWithoutStatus(tx, workDate);
    for (const s of silent)
      for (const m of s.members) {
        const emp = m.user.employee;
        if (!emp || !off.expected(emp)) continue;
        await raiseForDay(tx, {
          employeeId: emp.id,
          workDate,
          kind: "SILENT_SITE",
          dedupeKey: `SILENT_SITE:${s.id}:${workDate}:${emp.id}`,
          severity: 1,
          projectId: s.id,
          sourceType: "Project",
          sourceId: s.id,
        });
      }
    const posted = await tx.morningStatus.groupBy({
      by: ["status"],
      where: { workDate: asDbDate(workDate) },
      _count: true,
    });
    const count = (k: string) => posted.find((p) => p.status === k)?._count ?? 0;
    await notifyRoles(tx, ["MANAGER", "OWNER"], {
      type: BOARD,
      title: `حالة المواقع الصبح: ${count("RUNNING")} شغالة · ${count("MATERIALS_ON_THE_WAY") + count("NO_WORK_TODAY")} بسبب · ${silent.length} ساكتة`,
      url: "/attendance",
      data: { workDate },
    });
    return { silent: silent.length };
  });
}
