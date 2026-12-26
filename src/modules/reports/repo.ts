/** Scoped reads for daily reports: field draft, nightly review queue, detail, month report per engineer. */
import "server-only";
import { assertCan, LIST, scopedProjectWhere, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { NotFound } from "@/lib/errors";
import { addDays, asDbDate, cairoTimeToUtc, todayCairo } from "@/lib/time";
import { PAYROLL_FROZEN } from "@/modules/payroll/frozen";
import { getSettings } from "@/modules/settings/service";
import { readChecklist } from "@/modules/tasks/rules";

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

/** The material requests one person sent for a site on one day ("tomorrow's needs" that the office can act on). */
async function requestsOn(projectId: string, userId: string, workDate: string) {
  const rows = await db.purchaseRequest.findMany({
    where: {
      projectId,
      createdById: userId,
      createdAt: { gte: cairoTimeToUtc(workDate, "00:00"), lt: cairoTimeToUtc(addDays(workDate, 1), "00:00") },
    },
    select: {
      id: true,
      status: true,
      lines: { select: { qty: true, unit: { select: { nameAr: true } }, material: { select: { nameAr: true } } } },
    },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    lines: r.lines.map((l) => ({ material: l.material.nameAr, qty: l.qty.toString(), unit: l.unit.nameAr })),
  }));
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
        priority: true,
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
  const set = await getSettings(db, ["reports.lateSubmitDays"]);
  return {
    project,
    workDate,
    /** Still inside the writing window (`reports.lateSubmitDays`): an older day is read-only. */
    editable: workDate >= addDays(todayCairo(), -Number(set["reports.lateSubmitDays"])),
    hasSession: !!session,
    open: !!session && !session.checkOutAt,
    tasks: tasks.map((t) => ({
      id: t.id,
      title: t.title,
      priority: t.priority,
      status: t.status,
      blockedReason: t.blockedReason,
      doneQty: t.doneQty?.toString() ?? null,
      photos: t._count.media,
    })),
    issued: await issuedOn(projectId, workDate),
    requests: await requestsOn(projectId, ctx.userId, workDate),
    report,
  };
}

/** The engineer's reports that can still be written: MISSING within `reports.lateSubmitDays` (Q9). */
export async function ownMissing(ctx: Ctx) {
  assertCan(ctx, "report.submit", LIST);
  const set = await getSettings(db, ["reports.lateSubmitDays"]);
  const from = addDays(todayCairo(), -Number(set["reports.lateSubmitDays"]));
  return db.dailyReport.findMany({
    where: { authorId: ctx.userId, status: "MISSING", workDate: { gte: asDbDate(from) } },
    select: { id: true, workDate: true, project: { select: { id: true, name: true } } },
    orderBy: { workDate: "desc" },
  });
}

/** The engineer's latest reports with their status, each openable (the reviewer's comment included). */
export async function ownRecent(ctx: Ctx) {
  assertCan(ctx, "report.submit", LIST);
  const rows = await db.dailyReport.findMany({
    where: { authorId: ctx.userId },
    select: {
      id: true,
      workDate: true,
      status: true,
      reviewComment: true,
      project: { select: { id: true, name: true } },
    },
    orderBy: [{ workDate: "desc" }, { createdAt: "desc" }],
    take: 14,
  });
  return rows.map((r) => ({
    id: r.id,
    workDate: day(r.workDate),
    status: r.status,
    reviewComment: r.status === "REJECTED" ? r.reviewComment : null,
    projectId: r.project.id,
    projectName: r.project.name,
  }));
}

/** Photos per report: the report's own and those of its tasks, each counted once. */
async function photosPerReport(reportIds: string[]) {
  const media = await db.mediaAsset.findMany({
    where: {
      purgedAt: null,
      OR: [{ dailyReportId: { in: reportIds } }, { task: { dailyReportId: { in: reportIds } } }],
    },
    select: { dailyReportId: true, task: { select: { dailyReportId: true } } },
  });
  const count = new Map<string, number>();
  for (const p of media) {
    const id = p.dailyReportId ?? p.task?.dailyReportId;
    if (id) count.set(id, (count.get(id) ?? 0) + 1);
  }
  return count;
}

export interface QueueFilter {
  filter?: "attention" | "all";
  projectId?: string;
  authorId?: string;
  date?: string;
}

/**
 * Nightly review (exception-first): every report not yet reviewed, however old; flagged, incomplete and missing ones
 * first, then the clean ones that can be bulk-accepted. `filter: "attention"` hides the clean ones.
 */
export async function reviewQueue(ctx: Ctx, f: QueueFilter = {}) {
  assertCan(ctx, "report.view", LIST);
  const own = ctx.role === "SITE_ENGINEER" ? { authorId: ctx.userId } : {};
  const [all, frozen] = await Promise.all([
    db.dailyReport.findMany({
      where: { status: { in: ["SUBMITTED", "INCOMPLETE", "MISSING"] }, project: scopedProjectWhere(ctx), ...own },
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
        _count: { select: { tasks: { where: { status: { not: "CANCELLED" } } } } },
      },
      orderBy: [{ workDate: "desc" }, { submittedAt: "asc" }],
    }),
    db.payrollRun.findMany({
      where: { status: { in: [...PAYROLL_FROZEN] } },
      select: { periodFrom: true, periodTo: true },
    }),
  ]);
  // a MISSING day inside an approved payroll can no longer be excused: nothing is left to decide there
  const open = all.filter(
    (r) => r.status !== "MISSING" || !frozen.some((p) => r.workDate >= p.periodFrom && r.workDate <= p.periodTo),
  );
  const options = {
    projects: [...new Map(open.map((r) => [r.project.id, r.project])).values()],
    engineers: [...new Map(open.map((r) => [r.author.id, r.author])).values()],
  };
  const rows = open.filter(
    (r) =>
      (!f.projectId || r.project.id === f.projectId) &&
      (!f.authorId || r.author.id === f.authorId) &&
      (!f.date || day(r.workDate) === f.date),
  );
  const needs = (r: { status: string; flags: string[] }) => r.status !== "SUBMITTED" || r.flags.length > 0;
  const sorted = [...rows.filter(needs), ...rows.filter((r) => !needs(r))];
  const shown = f.filter === "attention" ? sorted.filter(needs) : sorted;
  const photos = await photosPerReport(shown.map((r) => r.id));
  const reviewed = await db.dailyReport.count({
    where: {
      workDate: f.date ? asDbDate(f.date) : { gte: asDbDate(addDays(todayCairo(), -6)) },
      status: { in: ["ACCEPTED", "REJECTED"] },
      project: scopedProjectWhere(ctx),
      ...(f.projectId ? { projectId: f.projectId } : {}),
      ...(f.authorId ? { authorId: f.authorId } : {}),
      ...own,
    },
  });
  return {
    options,
    counts: { attention: rows.filter(needs).length, clean: rows.length - rows.filter(needs).length, reviewed },
    rows: shown.map(({ _count, ...r }) => ({
      ...r,
      workDate: day(r.workDate),
      needsLook: needs(r),
      taskCount: _count.tasks,
      photos: photos.get(r.id) ?? 0,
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
          priority: true,
          checklist: true,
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
      checklist: readChecklist(t.checklist),
    })),
    sessions,
    requests: await requestsOn(r.project.id, r.author.id, day(r.workDate)),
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
        handedIn: n(reports, "SUBMITTED", "INCOMPLETE", "ACCEPTED", "REJECTED"),
      },
      pings: { ok: n(pings, "OK"), late: n(pings, "LATE"), missed: n(pings, "MISSED", "FAILED") },
      confirmedExceptions: exceptions,
    });
  }
  return { month, from, to, rows: out };
}
