/**
 * Daily reports (docs/modules/07-tasks-daily-reports.md "Daily report"; defaults docs/plans/phase-6.md Q6–Q10).
 * State machine and freezing are enforced by the DB (guard_daily_report); writes only here.
 */
import "server-only";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { audit } from "@/lib/audit";
import { db, type Tx } from "@/lib/db";
import { Conflict, Forbidden, NotFound, Validation } from "@/lib/errors";
import { addDays, asDbDate, cairoTimeToUtc, dmy, todayCairo, workDateOf } from "@/lib/time";
import { notifyUsers } from "@/modules/notifications/service";
import { notify } from "@/modules/tasks/notify";
import { getSettings } from "@/modules/settings/service";
import { computeFlags, lockReportKey } from "./core";
import { bulkAcceptInput, reportInput, reviewInput } from "@/modules/tasks/schema";
import { PAYROLL_FROZEN } from "@/modules/payroll/frozen";

const day = (d: Date) => d.toISOString().slice(0, 10);

/** The engineer's own screen for one day at one site. */
const fieldReportUrl = (projectId: string, workDate: string) =>
  `/field/report?projectId=${projectId}&workDate=${workDate}`;

/**
 * Submit (or edit before review) the day's report for one site. A MISSING report can still be written within
 * `reports.lateSubmitDays` (it becomes late, Q9). Idempotent by clientMutationId.
 */
export async function submitReport(ctx: Ctx, raw: unknown) {
  const i = reportInput.parse(raw);
  assertCan(ctx, "report.submit", { projectId: i.projectId });
  const replay = await db.dailyReport.findUnique({
    where: { clientMutationId: i.clientMutationId },
    select: { id: true, authorId: true, status: true, flags: true },
  });
  if (replay) {
    if (replay.authorId !== ctx.userId) throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم قبل كده");
    return { reportId: replay.id, status: replay.status, flags: replay.flags, replay: true };
  }
  const today = todayCairo();
  const workDate = i.workDate ?? today;
  return db.$transaction(async (tx) => {
    const set = await getSettings(tx, ["reports.lateSubmitDays"]);
    if (workDate > today || workDate < addDays(today, -Number(set["reports.lateSubmitDays"])))
      throw Validation("مينفعش تكتب تقرير لليوم ده", [{ path: ["workDate"], message: "REPORT_DAY" }]);
    await lockReportKey(tx, i.projectId, ctx.userId, workDate);
    // the replay check again under the lock (two deliveries of the same submission can race)
    const again = await tx.dailyReport.findUnique({
      where: { clientMutationId: i.clientMutationId },
      select: { id: true, status: true, flags: true },
    });
    if (again) return { reportId: again.id, status: again.status, flags: again.flags, replay: true };
    const session = await tx.attendanceSession.findFirst({
      where: { userId: ctx.userId, projectId: i.projectId, workDate: asDbDate(workDate) },
      orderBy: { checkInAt: "desc" },
      select: { id: true },
    });
    if (!session) throw Conflict("NO_SESSION", "مفيش حضور في الموقع ده في اليوم ده");
    const existing = await tx.dailyReport.findUnique({
      where: {
        projectId_authorId_workDate: { projectId: i.projectId, authorId: ctx.userId, workDate: asDbDate(workDate) },
      },
      select: { id: true, status: true, isLate: true, sessionId: true, clientMutationId: true },
    });
    if (existing && (existing.status === "ACCEPTED" || existing.status === "REJECTED"))
      throw Conflict("REPORT_REVIEWED", "التقرير اتراجع خلاص");
    const status = i.incomplete ? ("INCOMPLETE" as const) : ("SUBMITTED" as const);
    // a first sending is judged now; editing a written report never changes whether it was on time
    const isLate =
      existing && existing.status !== "MISSING" ? existing.isLate : existing?.status === "MISSING" || workDate < today;
    const sessionTaken = await tx.dailyReport.findUnique({ where: { sessionId: session.id }, select: { id: true } });
    const data = {
      status,
      summary: i.summary,
      problems: i.problems,
      tomorrowNeeds: i.tomorrowNeeds,
      workersCount: i.workersCount ?? null,
      incompleteReason: i.incomplete ? i.incompleteReason : null,
      submittedAt: new Date(),
      isLate,
      clientMutationId: i.clientMutationId,
      capturedAt: i.capturedAt ? new Date(i.capturedAt) : null,
    };
    const report = existing
      ? await tx.dailyReport.update({
          where: { id: existing.id },
          // the client mutation id of a report is its first written submission (a late one replaces MISSING's null)
          data: {
            ...data,
            clientMutationId: existing.clientMutationId ?? i.clientMutationId,
            ...(existing.sessionId || (sessionTaken && sessionTaken.id !== existing.id)
              ? {}
              : { sessionId: session.id }),
          },
          select: { id: true },
        })
      : await tx.dailyReport.create({
          data: {
            ...data,
            projectId: i.projectId,
            authorId: ctx.userId,
            workDate: asDbDate(workDate),
            sessionId: sessionTaken ? null : session.id,
          },
          select: { id: true },
        });
    // the day's tasks of this engineer at this site belong to the report
    await tx.task.updateMany({
      where: {
        projectId: i.projectId,
        assigneeId: ctx.userId,
        workDate: asDbDate(workDate),
        dailyReportId: null,
        status: { not: "CANCELLED" },
      },
      data: { dailyReportId: report.id },
    });
    if (i.photoIds.length || i.photoMutationIds.length) {
      const photos = await tx.mediaAsset.findMany({
        where: { OR: [{ id: { in: i.photoIds } }, { clientMutationId: { in: i.photoMutationIds } }] },
        select: { id: true, uploadedById: true, projectId: true, kind: true, dailyReportId: true },
      });
      if (photos.length !== new Set([...i.photoIds, ...i.photoMutationIds]).size)
        throw Conflict("PHOTO_NOT_UPLOADED", "فيه صورة لسه ماوصلتش؛ استنى الإرسال وحاول تاني");
      for (const p of photos) {
        if (p.uploadedById !== ctx.userId || p.projectId !== i.projectId || p.kind !== "PHOTO")
          throw Validation("الصورة دي مش بتاعة التقرير ده", [{ message: "PHOTO_NOT_OWN" }]);
        if (!p.dailyReportId) await tx.mediaAsset.update({ where: { id: p.id }, data: { dailyReportId: report.id } });
      }
    }
    const flags = await computeFlags(tx, report.id);
    await tx.dailyReport.update({ where: { id: report.id }, data: { flags } });
    // the manager hears a report arrive once, not on every edit of it
    if (!existing || existing.status === "MISSING") {
      const managers = await tx.user.findMany({
        where: { role: "MANAGER", banned: false, id: { not: ctx.userId } },
        select: { id: true },
      });
      const who = await tx.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { name: true } });
      const site = await tx.project.findUniqueOrThrow({ where: { id: i.projectId }, select: { name: true } });
      await notify(
        tx,
        managers.map((u) => u.id),
        {
          type: "report.submitted",
          title: status === "INCOMPLETE" ? "تقرير ناقص وصل" : "تقرير جديد وصل",
          body: `${who.name} · ${site.name} · ${dmy(workDate)}`,
          url: `/reports/${report.id}`,
        },
        { push: false },
      );
    }
    await audit(tx, {
      actorId: ctx.userId,
      action: "report.submit",
      entityType: "DailyReport",
      entityId: report.id,
      before: existing ? { status: existing.status } : undefined,
      after: { status, workDate, flags, isLate },
    });
    return { reportId: report.id, status, flags, replay: false };
  });
}

/** Accept or reject (comment required). A MISSING report can be accepted as excused with a comment (Q9). */
export async function reviewReport(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "report.review");
  const i = reviewInput.parse(raw);
  return db.$transaction((tx) => reviewInTx(tx, ctx, i));
}

async function reviewInTx(
  tx: Tx,
  ctx: Ctx,
  i: { reportId: string; decision: "ACCEPT" | "REJECT"; comment: string | null; clientNote: string | null },
  opts: { requireClean?: boolean } = {},
) {
  const head = await tx.dailyReport.findUnique({
    where: { id: i.reportId },
    select: { projectId: true, authorId: true, workDate: true },
  });
  if (!head) throw NotFound("التقرير");
  await lockReportKey(tx, head.projectId, head.authorId, day(head.workDate));
  const rows = await tx.$queryRaw<{ status: string }[]>`
    SELECT "status"::text AS "status" FROM "DailyReport" WHERE "id" = ${i.reportId} FOR UPDATE`;
  const status = rows[0]!.status;
  if (head.authorId === ctx.userId) throw Forbidden();
  if (status === "ACCEPTED" || status === "REJECTED") throw Conflict("REPORT_REVIEWED", "التقرير اتراجع خلاص");
  if (status === "MISSING" && (i.decision === "REJECT" || !i.comment))
    throw Validation("التقرير الناقص يتقبل بعذر مكتوب بس", [{ path: ["comment"], message: "MISSING_EXCUSE" }]);
  // lock order: key → report → its tasks (field changes wait for the decision, then see the frozen day)
  await tx.$queryRaw`SELECT "id" FROM "Task" WHERE "dailyReportId" = ${i.reportId} ORDER BY "id" FOR UPDATE`;
  // flags as of now (tasks may have changed since submission); bulk accept refuses anything flagged
  const flags = status === "MISSING" ? [] : await computeFlags(tx, i.reportId);
  if (opts.requireClean && (status !== "SUBMITTED" || flags.length > 0))
    throw Conflict("REPORT_FLAGGED", "التقرير محتاج نظرة قبل القبول");
  const next = i.decision === "ACCEPT" ? "ACCEPTED" : "REJECTED";
  await tx.dailyReport.update({
    where: { id: i.reportId },
    data: {
      status: next,
      ...(status === "MISSING" ? {} : { flags }),
      reviewedById: ctx.userId,
      reviewedAt: new Date(),
      reviewComment: i.comment,
      clientNote: i.decision === "ACCEPT" ? i.clientNote : null,
    },
  });
  if (next === "ACCEPTED") {
    // Q6: contractor evidence only from accepted reports (one row per task)
    const done = await tx.task.findMany({
      // a day-rate contractor's task may have no quantity: the row is still the evidence
      where: { dailyReportId: i.reportId, status: "DONE", contractorId: { not: null } },
      select: { id: true, projectId: true, contractorId: true, workDate: true, estimateLineId: true, doneQty: true },
    });
    if (done.length)
      await tx.contractorWorkLog.createMany({
        data: done.map((t) => ({
          projectId: t.projectId,
          contractorId: t.contractorId!,
          workDate: t.workDate,
          estimateLineId: t.estimateLineId,
          taskId: t.id,
          qtyDone: t.doneQty,
          createdById: ctx.userId,
        })),
        skipDuplicates: true,
      });
    await notify(
      tx,
      [head.authorId],
      {
        type: "report.accepted",
        title: "تقريرك اتقبل",
        body: `تقرير يوم ${dmy(day(head.workDate))}`,
        url: fieldReportUrl(head.projectId, day(head.workDate)),
      },
      { push: false },
    );
  } else {
    await notifyUsers(tx, [head.authorId], {
      type: "report.rejected",
      title: "التقرير اترفض",
      body: i.comment ?? "",
      url: fieldReportUrl(head.projectId, day(head.workDate)),
    });
  }
  await audit(tx, {
    actorId: ctx.userId,
    action: "report.review",
    entityType: "DailyReport",
    entityId: i.reportId,
    before: { status },
    after: { status: next, comment: i.comment },
  });
  return { reportId: i.reportId, status: next };
}

/** Nightly bulk accept: unflagged SUBMITTED reports only; everything else is skipped (and counted). */
export async function bulkAccept(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "report.review");
  const { reportIds } = bulkAcceptInput.parse(raw);
  let accepted = 0;
  let skipped = 0;
  for (const id of [...new Set(reportIds)].sort()) {
    const r = await db.dailyReport.findUnique({ where: { id }, select: { status: true, flags: true, authorId: true } });
    if (!r || r.status !== "SUBMITTED" || r.flags.length > 0 || r.authorId === ctx.userId) {
      skipped += 1;
      continue;
    }
    try {
      // flags are recomputed under the lock; anything flagged by now is skipped
      await db.$transaction((tx) =>
        reviewInTx(
          tx,
          ctx,
          { reportId: id, decision: "ACCEPT", comment: null, clientNote: null },
          { requireClean: true },
        ),
      );
      accepted += 1;
    } catch {
      skipped += 1; // reviewed meanwhile
    }
  }
  return { accepted, skipped };
}

/** Days finalised by each 02:00 run: the day that ended and the two before it (Q8). */
export const MISSING_CATCH_UP_DAYS = 3;

/**
 * 02:00 Cairo: a site engineer's worked day at a site without a report becomes MISSING (docs Acceptance).
 * Days inside approved or locked payroll runs are skipped. Idempotent (unique site/author/day).
 */
export async function markMissing(now = new Date()) {
  const ended = addDays(workDateOf(now), -1);
  const from = addDays(ended, -(MISSING_CATCH_UP_DAYS - 1));
  const sessions = await db.attendanceSession.findMany({
    where: {
      workDate: { gte: asDbDate(from), lte: asDbDate(ended) },
      user: { role: "SITE_ENGINEER" },
    },
    select: { userId: true, projectId: true, workDate: true },
    orderBy: [{ workDate: "asc" }, { userId: "asc" }],
  });
  const locked = await db.payrollRun.findMany({
    where: {
      status: { in: [...PAYROLL_FROZEN] },
      periodTo: { gte: asDbDate(from) },
      periodFrom: { lte: asDbDate(ended) },
    },
    select: { periodFrom: true, periodTo: true },
  });
  const seen = new Set<string>();
  let created = 0;
  for (const s of sessions) {
    const key = `${s.projectId}:${s.userId}:${day(s.workDate)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (locked.some((r) => s.workDate >= r.periodFrom && s.workDate <= r.periodTo)) continue;
    // one day failing (e.g. a payroll run locked meanwhile) never stops the others
    const r = await db
      .$transaction(async (tx) => {
        await lockReportKey(tx, s.projectId, s.userId, day(s.workDate));
        const n = await tx.dailyReport.createMany({
          data: [{ projectId: s.projectId, authorId: s.userId, workDate: s.workDate, status: "MISSING" }],
          skipDuplicates: true,
        });
        if (n.count)
          await notifyUsers(tx, [s.userId], {
            type: "report.missing",
            title: "تقرير ناقص",
            body: `مفيش تقرير يوم ${dmy(day(s.workDate))}`,
            url: fieldReportUrl(s.projectId, day(s.workDate)),
          });
        return n.count;
      })
      .catch((e: unknown) => {
        console.error(`[reports.mark-missing] ${key}:`, (e as Error).message);
        return 0;
      });
    created += r;
  }
  return { created, days: MISSING_CATCH_UP_DAYS };
}

/** Phase 8 reader: MISSING and REJECTED reports of one engineer in a period, with ids for the payslip lines. */
export async function reportsForPayroll(userId: string, from: string, to: string) {
  return db.dailyReport.findMany({
    where: {
      authorId: userId,
      status: { in: ["MISSING", "REJECTED"] },
      workDate: { gte: asDbDate(from), lte: asDbDate(to) },
    },
    select: { id: true, workDate: true, status: true, projectId: true },
    orderBy: { workDate: "asc" },
  });
}

/** Check-out hook (phase 6): does this site engineer have a written report for the session's site and day? */
export async function hasWrittenReport(tx: Tx, userId: string, projectId: string, workDate: Date) {
  const r = await tx.dailyReport.findUnique({
    where: { projectId_authorId_workDate: { projectId, authorId: userId, workDate } },
    select: { status: true },
  });
  return !!r && r.status !== "MISSING";
}
