/**
 * Worker jobs for attendance (src/lib/jobs/names.ts schedules, Cairo wall clock): auto-close forgotten sessions and
 * finalise the day (absences), the morning reminder and the 7:35 board (silent sites).
 */
import "server-only";
import { db } from "@/lib/db";
import { sendPush } from "@/lib/push";
import { addDays, asDbDate, cairoTimeToUtc, workDateOf } from "@/lib/time";
import { notifyRoles } from "@/modules/notifications/service";
import { getSettings } from "@/modules/settings/service";
import { deriveDayInTx, lockEmployeeDay, raiseException, raiseForDay } from "./core";
import { isWorkingDay } from "./rules";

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

async function activeSitesWithoutStatus(workDate: string) {
  return db.project.findMany({
    where: { status: "ACTIVE", morningStatuses: { none: { workDate: asDbDate(workDate) } } },
    select: {
      id: true,
      code: true,
      name: true,
      members: {
        where: { role: "SITE_ENGINEER" },
        select: { userId: true, user: { select: { employee: { select: { id: true } } } } },
      },
    },
  });
}

/** 06:55: remind site engineers to post the morning status. */
export async function morningReminder(now = new Date()) {
  const sites = await activeSitesWithoutStatus(workDateOf(now));
  let sent = 0;
  for (const s of sites)
    for (const m of s.members)
      sent += await sendPush(m.userId, {
        title: "صباح الخير — ابعت حالة الموقع",
        body: s.name,
        url: "/field/morning",
        tag: `morning:${s.id}`,
      });
  return { sites: sites.length, sent };
}

/** 07:35: sites that said nothing get a SILENT_SITE exception per engineer; managers get the board. */
export async function morningBoard(now = new Date()) {
  const workDate = workDateOf(now);
  const silent = await activeSitesWithoutStatus(workDate);
  await db.$transaction(async (tx) => {
    for (const s of silent)
      for (const m of s.members) {
        const empId = m.user.employee?.id;
        if (!empId) continue;
        const emp = await tx.employee.findUniqueOrThrow({ where: { id: empId }, select: { schedule: true } });
        if (!isWorkingDay(workDate, emp.schedule, false, false)) continue;
        await raiseForDay(tx, {
          employeeId: empId,
          workDate,
          kind: "SILENT_SITE",
          dedupeKey: `SILENT_SITE:${s.id}:${workDate}:${empId}`,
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
      type: "attendance.morning-board",
      title: `حالة المواقع الصبح: ${count("RUNNING")} شغالة · ${count("MATERIALS_ON_THE_WAY") + count("NO_WORK_TODAY")} بسبب · ${silent.length} ساكتة`,
      url: "/attendance",
    });
  });
  return { silent: silent.length };
}
