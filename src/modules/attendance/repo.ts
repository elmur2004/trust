/**
 * Attendance reads. Field DTOs never carry site coordinates (phase 5 Q2) or other people's data; staff reads need
 * attendance.view / attendance.reviewExceptions (O, M, A).
 */
import "server-only";
import { assertCan, scopedProjectWhere, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { haversineM } from "@/lib/geo";
import { asDbDate, cairoTimeToUtc, todayCairo, workDateOf } from "@/lib/time";
import { getSettings } from "@/modules/settings/service";

/** The engineer's Today: sites to check in at (nearest first), the open session, a pending ping, morning status. */
export async function fieldToday(ctx: Ctx, near?: { lat: number; lng: number } | null) {
  assertCan(ctx, "attendance.checkIn", { list: true });
  const today = todayCairo();
  const [projects, open, ping, s, subs] = await Promise.all([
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
    db.pushSubscription.count({ where: { userId: ctx.userId, disabledAt: null } }),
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
    push: subs > 0,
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
      select: { projectId: true, status: true, note: true, late: true, postedAt: true },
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
        morning: m ? { status: m.status, note: m.note, late: m.late, postedAt: m.postedAt.toISOString() } : null,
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
      const c = r.sourceId ? byId.get(r.sourceId) : undefined;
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

/** Month sheet: employees × days (status letters) for HR. */
export async function monthSheet(ctx: Ctx, month: string) {
  assertCan(ctx, "attendance.view");
  const [y, m] = month.split("-").map(Number) as [number, number];
  const from = `${y}-${String(m).padStart(2, "0")}-01`;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const to = `${y}-${String(m).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
  const [employees, days] = await Promise.all([
    db.employee.findMany({
      where: { isActive: true },
      orderBy: { code: "asc" },
      select: { id: true, code: true, fullName: true },
    }),
    db.attendanceDay.findMany({
      where: { workDate: { gte: asDbDate(from), lte: asDbDate(to) } },
      select: { employeeId: true, workDate: true, status: true, lateMinutes: true, exceptionsCount: true },
    }),
  ]);
  const key = (e: string, d: string) => `${e}|${d}`;
  const map = new Map(days.map((d) => [key(d.employeeId, d.workDate.toISOString().slice(0, 10)), d]));
  const dates = Array.from(
    { length: last },
    (_, k) => `${y}-${String(m).padStart(2, "0")}-${String(k + 1).padStart(2, "0")}`,
  );
  return {
    month,
    dates,
    rows: employees.map((e) => ({
      employee: e,
      days: dates.map((d) => {
        const x = map.get(key(e.id, d));
        return x ? { status: x.status, lateMinutes: x.lateMinutes, exceptions: x.exceptionsCount } : null;
      }),
    })),
  };
}

export const currentWorkDate = () => workDateOf(new Date());
