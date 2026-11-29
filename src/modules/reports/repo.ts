/** Scoped reads for daily reports: field draft, nightly review queue, detail, month report per engineer. */
import "server-only";
import { assertCan, LIST, scopedProjectWhere, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { NotFound } from "@/lib/errors";
import { addDays, asDbDate, cairoTimeToUtc, todayCairo } from "@/lib/time";

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Materials issued at a site on one day, from the ledger (posted ISSUE movements of the site store). */
async function issuedOn(projectId: string, workDate: string) {
  const rows = await db.stockMovement.findMany({
    where: {
      store: { projectId },
      type: "ISSUE",
      status: "POSTED",
      postedAt: { gte: cairoTimeToUtc(workDate, "00:00"), lt: cairoTimeToUtc(addDays(workDate, 1), "00:00") },
    },
    select: { id: true, qty: true, unit: { select: { nameAr: true } }, material: { select: { nameAr: true } } },
    orderBy: { postedAt: "asc" },
  });
  return rows.map((r) => ({ id: r.id, material: r.material.nameAr, qty: r.qty.toString(), unit: r.unit.nameAr }));
}

/** The field report form for one site today: tasks of the day, materials issued, and the report so far. */
export async function reportDraft(ctx: Ctx, projectId: string, workDate = todayCairo()) {
  assertCan(ctx, "report.submit", { projectId });
  const project = await db.project.findFirst({
    where: { id: projectId, ...scopedProjectWhere(ctx) },
    select: { id: true, name: true, code: true },
  });
  if (!project) throw NotFound("المشروع");
  const [tasks, report, session] = await Promise.all([
    db.task.findMany({
      where: { projectId, assigneeId: ctx.userId, workDate: asDbDate(workDate), status: { not: "CANCELLED" } },
      select: {
        id: true,
        title: true,
        status: true,
        blockedReason: true,
        doneQty: true,
        _count: { select: { media: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    db.dailyReport.findUnique({
      where: { projectId_authorId_workDate: { projectId, authorId: ctx.userId, workDate: asDbDate(workDate) } },
      select: {
        id: true,
        status: true,
        summary: true,
        problems: true,
        tomorrowNeeds: true,
        workersCount: true,
        incompleteReason: true,
        reviewComment: true,
        isLate: true,
      },
    }),
    db.attendanceSession.findFirst({
      where: { userId: ctx.userId, projectId, workDate: asDbDate(workDate) },
      select: { id: true, checkOutAt: true },
    }),
  ]);
  return {
    project,
    workDate,
    hasSession: !!session,
    open: !!session && !session.checkOutAt,
    tasks: tasks.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      blockedReason: t.blockedReason,
      doneQty: t.doneQty?.toString() ?? null,
      photos: t._count.media,
    })),
    issued: await issuedOn(projectId, workDate),
    report,
  };
}

/** The engineer's reports that still need writing: MISSING within the late window (Q9). */
export async function ownMissing(ctx: Ctx) {
  assertCan(ctx, "report.submit", LIST);
  const from = addDays(todayCairo(), -2);
  return db.dailyReport.findMany({
    where: { authorId: ctx.userId, status: "MISSING", workDate: { gte: asDbDate(from) } },
    select: { id: true, workDate: true, project: { select: { id: true, name: true } } },
    orderBy: { workDate: "desc" },
  });
}

/**
 * Nightly review (exception-first): flagged, incomplete and missing reports first, then the clean ones that can be
 * bulk-accepted. `filter: "attention"` hides the clean ones.
 */
export async function reviewQueue(ctx: Ctx, f: { filter?: "attention" | "all"; from?: string; to?: string } = {}) {
  assertCan(ctx, "report.view", LIST);
  const to = f.to ?? todayCairo();
  const from = f.from ?? addDays(to, -6);
  const rows = await db.dailyReport.findMany({
    where: {
      workDate: { gte: asDbDate(from), lte: asDbDate(to) },
      status: { in: ["SUBMITTED", "INCOMPLETE", "MISSING"] },
      project: scopedProjectWhere(ctx),
      ...(ctx.role === "SITE_ENGINEER" ? { authorId: ctx.userId } : {}),
    },
    select: {
      id: true,
      workDate: true,
      status: true,
      flags: true,
      isLate: true,
      summary: true,
      incompleteReason: true,
      submittedAt: true,
      project: { select: { id: true, name: true, code: true } },
      author: { select: { id: true, name: true } },
      _count: { select: { tasks: true, media: true } },
    },
    orderBy: [{ workDate: "desc" }, { submittedAt: "asc" }],
  });
  const needs = (r: (typeof rows)[number]) => r.status !== "SUBMITTED" || r.flags.length > 0;
  const sorted = [...rows.filter(needs), ...rows.filter((r) => !needs(r))];
  const reviewed = await db.dailyReport.count({
    where: {
      workDate: { gte: asDbDate(from), lte: asDbDate(to) },
      status: { in: ["ACCEPTED", "REJECTED"] },
      project: scopedProjectWhere(ctx),
    },
  });
  return {
    from,
    to,
    counts: { attention: rows.filter(needs).length, clean: rows.length - rows.filter(needs).length, reviewed },
    rows: (f.filter === "attention" ? sorted.filter(needs) : sorted).map((r) => ({
      ...r,
      workDate: day(r.workDate),
      needsLook: needs(r),
    })),
  };
}

/** One report with its tasks, photos, the day's issued materials and attendance context. */
export async function reportDetail(ctx: Ctx, reportId: string) {
  assertCan(ctx, "report.view", LIST);
  const r = await db.dailyReport.findFirst({
    where: {
      id: reportId,
      project: scopedProjectWhere(ctx),
      ...(ctx.role === "SITE_ENGINEER" ? { authorId: ctx.userId } : {}),
    },
    select: {
      id: true,
      workDate: true,
      status: true,
      flags: true,
      isLate: true,
      summary: true,
      problems: true,
      tomorrowNeeds: true,
      workersCount: true,
      incompleteReason: true,
      submittedAt: true,
      reviewComment: true,
      clientNote: true,
      reviewedAt: true,
      reviewedBy: { select: { name: true } },
      project: { select: { id: true, name: true, code: true } },
      author: { select: { id: true, name: true } },
      media: { where: { purgedAt: null }, select: { id: true, takenAt: true } },
      tasks: {
        select: {
          id: true,
          title: true,
          clientLabel: true,
          status: true,
          blockedReason: true,
          expectedQty: true,
          doneQty: true,
          addedBySelf: true,
          contractor: { select: { name: true } },
          estimateLine: { select: { descriptionSnapshotAr: true, unitSnapshot: true } },
          media: { where: { purgedAt: null }, select: { id: true, takenAt: true } },
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!r) throw NotFound("التقرير");
  const sessions = await db.attendanceSession.findMany({
    where: { userId: r.author.id, projectId: r.project.id, workDate: r.workDate },
    select: { checkInAt: true, checkOutAt: true, autoClosed: true, flagged: true },
    orderBy: { checkInAt: "asc" },
  });
  return {
    ...r,
    workDate: day(r.workDate),
    tasks: r.tasks.map((t) => ({
      ...t,
      expectedQty: t.expectedQty?.toString() ?? null,
      doneQty: t.doneQty?.toString() ?? null,
    })),
    sessions,
    issued: await issuedOn(r.project.id, day(r.workDate)),
  };
}

/**
 * Month report per site engineer (docs "Month report per engineer"): days worked, on time / late, absences,
 * reports by status, pings by status and confirmed exceptions — the evidence payroll lines link to.
 */
export async function monthReport(ctx: Ctx, month: string) {
  assertCan(ctx, "report.review");
  const from = `${month}-01`;
  const next = new Date(`${from}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const to = addDays(next.toISOString().slice(0, 10), -1);
  const engineers = await db.user.findMany({
    where: { role: "SITE_ENGINEER", banned: false },
    select: { id: true, name: true, employee: { select: { id: true } } },
    orderBy: { name: "asc" },
  });
  const range = { gte: asDbDate(from), lte: asDbDate(to) };
  const out = [];
  for (const e of engineers) {
    const [days, reports, pings, exceptions] = await Promise.all([
      e.employee
        ? db.attendanceDay.groupBy({
            by: ["status"],
            where: { employeeId: e.employee.id, workDate: range },
            _count: true,
          })
        : Promise.resolve([]),
      db.dailyReport.groupBy({ by: ["status"], where: { authorId: e.id, workDate: range }, _count: true }),
      db.locationPing.groupBy({ by: ["status"], where: { session: { userId: e.id, workDate: range } }, _count: true }),
      e.employee
        ? db.attendanceException.count({ where: { employeeId: e.employee.id, workDate: range, status: "CONFIRMED" } })
        : Promise.resolve(0),
    ]);
    const n = (xs: { status: string; _count: number }[], ...st: string[]) =>
      xs.filter((x) => st.includes(x.status)).reduce((a, x) => a + x._count, 0);
    out.push({
      userId: e.id,
      name: e.name,
      worked: n(days, "PRESENT", "LATE", "INCOMPLETE", "MISSION"),
      onTime: n(days, "PRESENT"),
      late: n(days, "LATE"),
      absent: n(days, "ABSENT"),
      reports: {
        submitted: n(reports, "SUBMITTED", "INCOMPLETE"),
        accepted: n(reports, "ACCEPTED"),
        rejected: n(reports, "REJECTED"),
        missing: n(reports, "MISSING"),
      },
      pings: { ok: n(pings, "OK"), late: n(pings, "LATE"), missed: n(pings, "MISSED", "FAILED") },
      confirmedExceptions: exceptions,
    });
  }
  return { month, from, to, rows: out };
}
