/**
 * Attendance reads. Field DTOs never carry site coordinates (phase 5 Q2) or other people's data; staff reads need
 * attendance.view / attendance.reviewExceptions (O, M, A).
 */
import "server-only";
import { assertCan, scopedProjectWhere, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { NotFound } from "@/lib/errors";
import { haversineM } from "@/lib/geo";
import { addDays, asDbDate, cairoTimeToUtc, todayCairo, workDateOf } from "@/lib/time";
import { getSettings } from "@/modules/settings/service";
import { frozenDays } from "./core";
import { monthTotals } from "./rules";

/** The engineer's Today: sites to check in at (nearest first), the open session, a pending ping, morning status. */
export async function fieldToday(ctx: Ctx, near?: { lat: number; lng: number } | null) {
  assertCan(ctx, "attendance.checkIn", { list: true });
  const today = todayCairo();
  const [projects, open, ping, s] = await Promise.all([
    db.project.findMany({
      where: { status: "ACTIVE", lat: { not: null }, ...scopedProjectWhere(ctx) },
      select: {
        id: true,
        code: true,
        name: true,
        address: true,
        lat: true,
        lng: true,
        radiusM: true,
        morningStatuses: { where: { workDate: asDbDate(today) }, select: { status: true, late: true } },
        members: { where: { userId: ctx.userId }, select: { userId: true } },
      },
      take: 50,
    }),
    db.attendanceSession.findFirst({
      where: { userId: ctx.userId, checkOutAt: null },
      select: {
        id: true,
        checkInAt: true,
        workDate: true,
        flagged: true,
        project: { select: { id: true, name: true, code: true } },
      },
    }),
    db.locationPing.findFirst({
      where: { status: "SENT", session: { userId: ctx.userId, checkOutAt: null }, lateUntil: { gt: new Date() } },
      orderBy: { sentAt: "asc" },
      select: { id: true, okUntil: true, lateUntil: true },
    }),
    getSettings(db, ["attendance.morningWindow"]),
  ]);
  const window = s["attendance.morningWindow"] as { from: string; to: string };
  const sites = projects
    .map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      address: p.address,
      radiusM: p.radiusM,
      // never the coordinates, and no exact distance either (three distances would locate the site): a bucket only
      sortKey: near ? haversineM(near, { lat: p.lat!.toNumber(), lng: p.lng!.toNumber() }) : Infinity,
      morning: p.morningStatuses[0] ?? null,
      mayPostMorning: ctx.role !== "STOREKEEPER" || p.members.length > 0,
    }))
    .sort((a, b) => a.sortKey - b.sortKey || a.name.localeCompare(b.name, "ar"))
    .map(({ sortKey, ...site }) => ({
      ...site,
      near:
        sortKey === Infinity
          ? null
          : sortKey < 500
            ? ("NEAR" as const)
            : sortKey < 3000
              ? ("CLOSE" as const)
              : ("FAR" as const),
    }));
  return {
    today,
    sites,
    open: open
      ? {
          sessionId: open.id,
          checkInAt: open.checkInAt.toISOString(),
          stale: open.workDate.toISOString().slice(0, 10) < today,
          flagged: open.flagged,
          project: open.project,
        }
      : null,
    ping: ping
      ? { pingId: ping.id, okUntil: ping.okUntil!.toISOString(), lateUntil: ping.lateUntil!.toISOString() }
      : null,
    morning: {
      from: window.from,
      to: window.to,
      open: new Date() >= cairoTimeToUtc(today, window.from) && new Date() <= cairoTimeToUtc(today, "12:00"),
    },
    /** Phase 6: a site engineer still has to write today's report for the open site before checking out. */
    reportDue: open ? await reportDue(ctx, open.project.id, open.workDate, today) : false,
  };
}

async function reportDue(ctx: Ctx, projectId: string, workDate: Date, today: string) {
  if (ctx.role !== "SITE_ENGINEER" || workDate.toISOString().slice(0, 10) < today) return false;
  const s = await getSettings(db, ["attendance.checkoutRequiresReport"]);
  if (!s["attendance.checkoutRequiresReport"]) return false;
  const r = await db.dailyReport.findUnique({
    where: { projectId_authorId_workDate: { projectId, authorId: ctx.userId, workDate } },
    select: { status: true },
  });
  return !r || r.status === "MISSING";
}
export type FieldToday = Awaited<ReturnType<typeof fieldToday>>;

/** The sites this person may send a morning status for (a storekeeper only where they are on the team). */
export async function morningSites(ctx: Ctx) {
  assertCan(ctx, "attendance.morningPost", { list: true });
  return db.project.findMany({
    where: {
      status: "ACTIVE",
      ...scopedProjectWhere(ctx),
      ...(ctx.role === "STOREKEEPER" ? { members: { some: { userId: ctx.userId } } } : {}),
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true, code: true },
  });
}

/** One ping the engineer is answering (no coordinates). */
export async function pingForUser(ctx: Ctx, pingId: string) {
  assertCan(ctx, "attendance.checkIn", { list: true });
  const p = await db.locationPing.findUnique({
    where: { id: pingId },
    select: {
      id: true,
      status: true,
      okUntil: true,
      lateUntil: true,
      session: { select: { userId: true, project: { select: { id: true, name: true, code: true } } } },
    },
  });
  if (!p || p.session.userId !== ctx.userId) return null;
  return {
    pingId: p.id,
    status: p.status,
    okUntil: p.okUntil?.toISOString() ?? null,
    lateUntil: p.lateUntil?.toISOString() ?? null,
    project: p.session.project,
  };
}

/** Staff board for a day: who is on site now, sessions, morning statuses, missed pings, field staff not checked in. */
export async function attendanceBoard(ctx: Ctx, workDate = todayCairo()) {
  assertCan(ctx, "attendance.view");
  const date = asDbDate(workDate);
  const [sessions, morning, projects, fieldStaff, openExceptions] = await Promise.all([
    db.attendanceSession.findMany({
      where: { workDate: date },
      orderBy: { checkInAt: "asc" },
      select: {
        id: true,
        checkInAt: true,
        checkOutAt: true,
        autoClosed: true,
        flagged: true,
        user: { select: { id: true, name: true } },
        project: { select: { id: true, code: true, name: true } },
        pings: { select: { status: true } },
      },
    }),
    db.morningStatus.findMany({
      where: { workDate: date },
      select: {
        projectId: true,
        status: true,
        note: true,
        late: true,
        postedAt: true,
        media: { where: { kind: "PHOTO", purgedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true } },
      },
    }),
    db.project.findMany({
      where: { status: "ACTIVE" },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
    }),
    db.user.findMany({
      where: { role: { in: ["SITE_ENGINEER", "STOREKEEPER"] }, banned: false },
      select: { id: true, name: true },
    }),
    db.attendanceException.count({ where: { status: "OPEN" } }),
  ]);
  const checkedIn = new Set(sessions.map((s) => s.user.id));
  const byProject = new Map(morning.map((m) => [m.projectId, m]));
  return {
    workDate,
    openExceptions,
    sessions: sessions.map((s) => ({
      id: s.id,
      user: s.user,
      project: s.project,
      checkInAt: s.checkInAt.toISOString(),
      checkOutAt: s.checkOutAt?.toISOString() ?? null,
      autoClosed: s.autoClosed,
      flagged: s.flagged,
      onSiteNow: !s.checkOutAt,
      pingsMissed: s.pings.filter((p) => p.status === "MISSED" || p.status === "FAILED").length,
      pingsOk: s.pings.filter((p) => p.status === "OK" || p.status === "LATE").length,
    })),
    sites: projects.map((p) => {
      const m = byProject.get(p.id);
      return {
        ...p,
        morning: m
          ? {
              status: m.status,
              note: m.note,
              late: m.late,
              postedAt: m.postedAt.toISOString(),
              photos: m.media.map((x) => x.id),
            }
          : null,
      };
    }),
    notCheckedIn: fieldStaff.filter((u) => !checkedIn.has(u.id)),
  };
}

const PAGE = 30;

/** Exception-first queue with the evidence a reviewer needs (map data, photos, attempts). */
export async function exceptionsQueue(
  ctx: Ctx,
  f: { status?: "OPEN" | "CONFIRMED" | "DISMISSED"; kind?: string; page?: number } = {},
) {
  assertCan(ctx, "attendance.reviewExceptions");
  const where = {
    status: f.status ?? "OPEN",
    ...(f.kind ? { kind: f.kind as never } : {}),
  };
  const page = Math.max(1, f.page ?? 1);
  const [rows, total] = await Promise.all([
    db.attendanceException.findMany({
      where,
      orderBy: [{ severity: "desc" }, { workDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * PAGE,
      take: PAGE,
      select: {
        id: true,
        kind: true,
        status: true,
        severity: true,
        workDate: true,
        detail: true,
        sourceType: true,
        sourceId: true,
        resolution: true,
        resolutionKind: true,
        createdAt: true,
        employee: { select: { id: true, fullName: true } },
        project: { select: { id: true, code: true, name: true, lat: true, lng: true, radiusM: true } },
      },
    }),
    db.attendanceException.count({ where }),
  ]);
  const checkIds = rows.filter((r) => r.sourceType === "GeofenceCheck" && r.sourceId).map((r) => r.sourceId!);
  // a ping's evidence is the answer that decided it, else the last attempt that did not pass
  const pingIds = rows.filter((r) => r.sourceType === "LocationPing" && r.sourceId).map((r) => r.sourceId!);
  const pings = await db.locationPing.findMany({
    where: { id: { in: pingIds } },
    select: {
      id: true,
      sentAt: true,
      respondedAt: true,
      checkId: true,
      attempts: { orderBy: { at: "desc" }, take: 1, select: { id: true } },
      _count: { select: { attempts: true } },
    },
  });
  const pingById = new Map(pings.map((p) => [p.id, p]));
  for (const p of pings) {
    const check = p.checkId ?? p.attempts[0]?.id;
    if (check) checkIds.push(check);
  }
  const checks = await db.geofenceCheck.findMany({
    where: { id: { in: checkIds } },
    select: {
      id: true,
      bestLat: true,
      bestLng: true,
      bestAccuracy: true,
      distanceM: true,
      reasons: true,
      selfieAssetId: true,
      sitePhotoAssetId: true,
      at: true,
    },
  });
  const byId = new Map(checks.map((c) => [c.id, c]));
  return {
    total,
    pageSize: PAGE,
    rows: rows.map((r) => {
      const ping = r.sourceType === "LocationPing" && r.sourceId ? pingById.get(r.sourceId) : undefined;
      const checkId = ping ? (ping.checkId ?? ping.attempts[0]?.id) : r.sourceId;
      const c = checkId ? byId.get(checkId) : undefined;
      return {
        id: r.id,
        kind: r.kind,
        status: r.status,
        severity: r.severity,
        workDate: r.workDate.toISOString().slice(0, 10),
        employee: r.employee,
        resolution: r.resolution,
        resolutionKind: r.resolutionKind,
        detail: r.detail as Record<string, unknown> | null,
        createdAt: r.createdAt.toISOString(),
        project: r.project ? { id: r.project.id, code: r.project.code, name: r.project.name } : null,
        ping: ping
          ? {
              sentAt: ping.sentAt?.toISOString() ?? null,
              respondedAt: ping.respondedAt?.toISOString() ?? null,
              attempts: ping._count.attempts,
            }
          : null,
        evidence: c
          ? {
              at: c.at.toISOString(),
              reasons: c.reasons,
              distanceM: c.distanceM?.toFixed(0) ?? null,
              accuracyM: c.bestAccuracy?.toFixed(0) ?? null,
              best: c.bestLat && c.bestLng ? { lat: c.bestLat.toFixed(7), lng: c.bestLng.toFixed(7) } : null,
              site:
                r.project?.lat && r.project.lng
                  ? { lat: r.project.lat.toFixed(7), lng: r.project.lng.toFixed(7), radiusM: r.project.radiusM }
                  : null,
              selfieId: c.selfieAssetId,
              sitePhotoId: c.sitePhotoAssetId,
            }
          : null,
      };
    }),
  };
}
export type ExceptionRow = Awaited<ReturnType<typeof exceptionsQueue>>["rows"][number];

/** ManualAttendance keeps the author's id only. */
async function userNames(ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = await db.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } });
  return new Map(rows.map((u) => [u.id, u.name]));
}

const monthRange = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dates = Array.from({ length: last }, (_, k) => `${month}-${String(k + 1).padStart(2, "0")}`);
  return { dates, from: asDbDate(dates[0]!), to: asDbDate(dates.at(-1)!) };
};

/**
 * Month sheet: employees × days with each person's totals, for HR and the Excel export. Staff who left during the
 * month still show when they have days in it.
 */
export async function monthSheet(ctx: Ctx, month: string) {
  assertCan(ctx, "attendance.view");
  const { dates, from, to } = monthRange(month);
  const range = { gte: from, lte: to };
  const [employees, days, manual, pings, confirmed] = await Promise.all([
    db.employee.findMany({
      where: { OR: [{ isActive: true }, { attendanceDays: { some: { workDate: range } } }] },
      orderBy: { code: "asc" },
      select: { id: true, code: true, fullName: true, userId: true },
    }),
    db.attendanceDay.findMany({
      where: { workDate: range },
      select: {
        employeeId: true,
        workDate: true,
        status: true,
        source: true,
        firstIn: true,
        lastOut: true,
        workedMinutes: true,
        lateMinutes: true,
        earlyLeaveMinutes: true,
        travelMinutes: true,
        exceptionsCount: true,
      },
    }),
    db.manualAttendance.findMany({
      where: { workDate: range, cancelledAt: null },
      select: { employeeId: true, workDate: true, createdById: true },
    }),
    db.locationPing.findMany({
      where: { status: { in: ["OK", "LATE", "MISSED", "FAILED"] }, session: { workDate: range } },
      select: { status: true, session: { select: { userId: true } } },
    }),
    db.attendanceException.groupBy({
      by: ["employeeId"],
      where: { workDate: range, status: "CONFIRMED" },
      _count: true,
    }),
  ]);
  const key = (e: string, d: Date | string) => `${e}|${typeof d === "string" ? d : d.toISOString().slice(0, 10)}`;
  const byDay = new Map(days.map((d) => [key(d.employeeId, d.workDate), d]));
  const names = await userNames(manual.map((m) => m.createdById));
  const byHand = new Map(manual.map((m) => [key(m.employeeId, m.workDate), names.get(m.createdById) ?? ""]));
  const confirmedBy = new Map(confirmed.map((c) => [c.employeeId, c._count]));
  const pingsBy = new Map<string, { ok: number; late: number; missed: number }>();
  for (const p of pings) {
    const n = pingsBy.get(p.session.userId) ?? { ok: 0, late: 0, missed: 0 };
    n[p.status === "OK" ? "ok" : p.status === "LATE" ? "late" : "missed"] += 1;
    pingsBy.set(p.session.userId, n);
  }
  return {
    month,
    dates,
    rows: employees.map(({ userId, ...employee }) => {
      const own = dates.map((d) => {
        const x = byDay.get(key(employee.id, d));
        return x
          ? {
              status: x.status,
              source: x.source,
              firstIn: x.firstIn?.toISOString() ?? null,
              lastOut: x.lastOut?.toISOString() ?? null,
              workedMinutes: x.workedMinutes,
              lateMinutes: x.lateMinutes,
              earlyLeaveMinutes: x.earlyLeaveMinutes,
              travelMinutes: x.travelMinutes,
              exceptions: x.exceptionsCount,
              manualBy: byHand.get(key(employee.id, d)) ?? null,
            }
          : null;
      });
      return {
        employee,
        days: own,
        totals: {
          ...monthTotals(own),
          pings: (userId && pingsBy.get(userId)) || { ok: 0, late: 0, missed: 0 },
          confirmed: confirmedBy.get(employee.id) ?? 0,
        },
      };
    }),
  };
}
export type MonthSheetData = Awaited<ReturnType<typeof monthSheet>>;

/** Everything behind one cell of the month sheet. */
export async function dayDetail(ctx: Ctx, employeeId: string, workDate: string) {
  assertCan(ctx, "attendance.view");
  const employee = await db.employee.findUnique({
    where: { id: employeeId },
    select: { id: true, fullName: true, userId: true, hireDate: true, endDate: true },
  });
  if (!employee) throw NotFound("الموظف");
  const date = asDbDate(workDate);
  const from = cairoTimeToUtc(workDate, "00:00");
  const to = cairoTimeToUtc(addDays(workDate, 1), "00:00");
  const [day, sessions, punches, exceptions, leave, manual, locked] = await Promise.all([
    db.attendanceDay.findUnique({ where: { employeeId_workDate: { employeeId, workDate: date } } }),
    employee.userId
      ? db.attendanceSession.findMany({
          where: { userId: employee.userId, workDate: date },
          orderBy: { checkInAt: "asc" },
          select: {
            id: true,
            checkInAt: true,
            checkOutAt: true,
            autoClosed: true,
            project: { select: { name: true } },
          },
        })
      : [],
    db.fingerprintRow.findMany({
      where: { employeeId, punchedAt: { gte: from, lt: to } },
      orderBy: { punchedAt: "asc" },
      select: { id: true, punchedAt: true, direction: true, isDuplicate: true },
    }),
    db.attendanceException.findMany({
      where: { employeeId, workDate: date },
      orderBy: { createdAt: "asc" },
      select: { id: true, kind: true, status: true },
    }),
    db.leaveRecord.findFirst({
      where: { employeeId, from: { lte: date }, to: { gte: date } },
      select: { type: true, note: true },
    }),
    db.manualAttendance.findFirst({
      where: { employeeId, workDate: date, cancelledAt: null },
      select: {
        id: true,
        inAt: true,
        outAt: true,
        reason: true,
        createdAt: true,
        createdById: true,
      },
    }),
    frozenDays(db, workDate, workDate),
  ]);
  return {
    employee: { id: employee.id, fullName: employee.fullName },
    own: employee.userId === ctx.userId,
    workDate,
    locked,
    /** Why this day cannot be corrected by hand (the same rules as office.saveManualDay), or null. */
    notCorrectable:
      workDate > todayCairo()
        ? ("future" as const)
        : date < employee.hireDate || (employee.endDate && date > employee.endDate)
          ? ("outside" as const)
          : null,
    day: day
      ? {
          status: day.status,
          source: day.source,
          firstIn: day.firstIn?.toISOString() ?? null,
          lastOut: day.lastOut?.toISOString() ?? null,
          workedMinutes: day.workedMinutes,
          lateMinutes: day.lateMinutes,
          earlyLeaveMinutes: day.earlyLeaveMinutes,
          travelMinutes: day.travelMinutes,
        }
      : null,
    sessions: sessions.map((s) => ({
      id: s.id,
      site: s.project.name,
      in: s.checkInAt.toISOString(),
      out: s.checkOutAt?.toISOString() ?? null,
      autoClosed: s.autoClosed,
    })),
    punches: punches.map((p) => ({
      id: p.id,
      at: p.punchedAt.toISOString(),
      direction: p.direction,
      duplicate: p.isDuplicate,
    })),
    exceptions,
    leave,
    manual: manual
      ? {
          id: manual.id,
          inAt: manual.inAt.toISOString(),
          outAt: manual.outAt?.toISOString() ?? null,
          reason: manual.reason,
          by: (await userNames([manual.createdById])).get(manual.createdById) ?? "",
          at: manual.createdAt.toISOString(),
        }
      : null,
  };
}
export type DayDetail = Awaited<ReturnType<typeof dayDetail>>;

/** A person's latest leave and mission records (employee page). */
export async function employeeLeaves(ctx: Ctx, employeeId: string) {
  assertCan(ctx, "attendance.view");
  const rows = await db.leaveRecord.findMany({
    where: { employeeId },
    orderBy: [{ from: "desc" }, { id: "desc" }],
    take: 30,
    select: { id: true, from: true, to: true, type: true, note: true },
  });
  return Promise.all(
    rows.map(async (r) => {
      const from = r.from.toISOString().slice(0, 10);
      const to = r.to.toISOString().slice(0, 10);
      return { id: r.id, from, to, type: r.type, note: r.note, locked: await frozenDays(db, from, to) };
    }),
  );
}
export type LeaveRow = Awaited<ReturnType<typeof employeeLeaves>>[number];

/** The device numbers whose punches are in a person's file (employee page), the one in use first. */
export async function employeeNumbers(ctx: Ctx, employeeId: string) {
  assertCan(ctx, "attendance.view");
  const e = await db.employee.findUnique({ where: { id: employeeId }, select: { fingerprintId: true } });
  const rows = await db.fingerprintRow.groupBy({
    by: ["rawEmployeeRef"],
    where: { employeeId },
    _count: { _all: true },
    _min: { punchedAt: true },
    _max: { punchedAt: true },
  });
  return rows
    .map((r) => ({
      ref: r.rawEmployeeRef,
      current: r.rawEmployeeRef === e?.fingerprintId,
      punches: r._count._all,
      from: workDateOf(r._min.punchedAt!),
      to: workDateOf(r._max.punchedAt!),
    }))
    .sort((a, b) => Number(b.current) - Number(a.current) || a.ref.localeCompare(b.ref));
}
export type NumberRow = Awaited<ReturnType<typeof employeeNumbers>>[number];

/** The phones registered for a person's account (employee page), newest use first. */
export async function employeeDevices(ctx: Ctx, employeeId: string) {
  assertCan(ctx, "attendance.view");
  const e = await db.employee.findUnique({ where: { id: employeeId }, select: { userId: true } });
  if (!e?.userId) return [];
  const rows = await db.device.findMany({
    where: { userId: e.userId },
    orderBy: [{ revokedAt: { sort: "desc", nulls: "first" } }, { lastSeenAt: "desc" }],
    take: 30,
    select: {
      id: true,
      label: true,
      userAgent: true,
      approved: true,
      firstSeenAt: true,
      lastSeenAt: true,
      revokedAt: true,
    },
  });
  return rows.map((d) => ({
    id: d.id,
    label: d.label,
    userAgent: d.userAgent,
    approved: d.approved,
    revoked: !!d.revokedAt,
    firstSeenAt: d.firstSeenAt.toISOString(),
    lastSeenAt: d.lastSeenAt.toISOString(),
  }));
}
export type DeviceRow = Awaited<ReturnType<typeof employeeDevices>>[number];

export const currentWorkDate = () => workDateOf(new Date());
