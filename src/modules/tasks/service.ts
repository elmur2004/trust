/**
 * Tasks (docs/modules/07-tasks-daily-reports.md "Tasks"; defaults docs/plans/phase-6.md Q1–Q5).
 * Writes only here, in transactions, audited. The DB freezes tasks of reviewed reports and refuses deletes.
 */
import "server-only";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { audit } from "@/lib/audit";
import { db, type Tx } from "@/lib/db";
import { Conflict, Forbidden, NotFound, Validation } from "@/lib/errors";
import { asDbDate, todayCairo } from "@/lib/time";
import { openDayReport, refreshFlags } from "@/modules/reports/core";
import { canMove, occursOn, type TaskStatus } from "./rules";
import {
  bulkTaskInput,
  cancelTaskInput,
  fieldTaskOp,
  selfTaskInput,
  taskInput,
  taskUpdateInput,
  templateInput,
  type FieldTaskOp,
  type TaskInput,
} from "./schema";

const day = (d: Date) => d.toISOString().slice(0, 10);

/** The assignee must work the site: a site engineer member of the project, or a storekeeper (unscoped, Q2). */
async function assertAssignee(tx: Tx, projectId: string, userId: string) {
  const u = await tx.user.findUnique({
    where: { id: userId },
    select: { role: true, banned: true, projectMembers: { where: { projectId }, select: { userId: true } } },
  });
  if (!u || u.banned) throw Validation("الشخص ده مش موجود", [{ path: ["assigneeId"], message: "ASSIGNEE" }]);
  if (u.role === "STOREKEEPER") return;
  if (u.role !== "SITE_ENGINEER" || u.projectMembers.length === 0)
    throw Validation("لازم يكون مهندس على الموقع ده", [{ path: ["assigneeId"], message: "ASSIGNEE_NOT_MEMBER" }]);
}

async function assertRefs(
  tx: Tx,
  projectId: string,
  i: { estimateLineId?: string | null; contractorId?: string | null },
) {
  const p = await tx.project.findUnique({
    where: { id: projectId },
    select: { status: true, acceptedVersionId: true },
  });
  if (!p) throw NotFound("المشروع");
  if (p.status !== "ACTIVE" && p.status !== "PLANNED")
    throw Conflict("PROJECT_NOT_ACTIVE", "المشروع مش شغال؛ مينفعش تتضاف له تاسكات");
  if (i.estimateLineId) {
    const l = await tx.estimateLine.findUnique({ where: { id: i.estimateLineId }, select: { versionId: true } });
    if (!l || !p.acceptedVersionId || l.versionId !== p.acceptedVersionId)
      throw Validation("البند مش من مقايسة المشروع", [{ path: ["estimateLineId"], message: "LINE_NOT_IN_PROJECT" }]);
  }
  if (i.contractorId) {
    const a = await tx.contractorAssignment.findFirst({
      where: { projectId, contractorId: i.contractorId },
      select: { id: true },
    });
    if (!a)
      throw Validation("المقاول مش متعين على الموقع ده", [
        { path: ["contractorId"], message: "CONTRACTOR_NOT_ON_SITE" },
      ]);
  }
}

const createData = (ctx: Ctx, i: TaskInput) => ({
  projectId: i.projectId,
  assigneeId: i.assigneeId,
  workDate: asDbDate(i.workDate),
  title: i.title,
  clientLabel: i.clientLabel,
  clientVisible: i.clientVisible,
  description: i.description,
  priority: i.priority,
  estimateLineId: i.estimateLineId ?? null,
  contractorId: i.contractorId ?? null,
  expectedQty: i.expectedQty ?? null,
  requiresPhoto: i.requiresPhoto,
  createdById: ctx.userId,
});

/** Owner/manager assigns one task (Q1). */
export async function createTask(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "task.assign");
  const i = taskInput.parse(raw);
  return db.$transaction(async (tx) => {
    await assertRefs(tx, i.projectId, i);
    await assertAssignee(tx, i.projectId, i.assigneeId);
    const report = await openDayReport(tx, i.projectId, i.assigneeId, i.workDate);
    const t = await tx.task.create({
      data: { ...createData(ctx, i), dailyReportId: report?.id ?? null },
      select: { id: true },
    });
    if (report) await refreshFlags(tx, report.id);
    await audit(tx, { actorId: ctx.userId, action: "task.create", entityType: "Task", entityId: t.id, after: i });
    return { taskId: t.id };
  });
}

/** The same task on several sites / for several engineers (the planner's bulk assign). */
export async function bulkAssign(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "task.assign");
  const b = bulkTaskInput.parse(raw);
  return db.$transaction(async (tx) => {
    const ids: string[] = [];
    for (const t of b.targets) {
      const i = { ...b, ...t } as TaskInput;
      await assertRefs(tx, i.projectId, i);
      await assertAssignee(tx, i.projectId, i.assigneeId);
      const report = await openDayReport(tx, i.projectId, i.assigneeId, i.workDate);
      const row = await tx.task.create({
        data: { ...createData(ctx, i), dailyReportId: report?.id ?? null },
        select: { id: true },
      });
      if (report) await refreshFlags(tx, report.id);
      ids.push(row.id);
      await audit(tx, { actorId: ctx.userId, action: "task.create", entityType: "Task", entityId: row.id, after: i });
    }
    return { taskIds: ids };
  });
}

async function lockTask(tx: Tx, taskId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Task" WHERE "id" = ${taskId} FOR UPDATE`;
  if (!rows[0]) throw NotFound("التاسك");
  return tx.task.findUniqueOrThrow({
    where: { id: taskId },
    select: {
      id: true,
      projectId: true,
      assigneeId: true,
      workDate: true,
      status: true,
      requiresPhoto: true,
      doneQty: true,
      dailyReportId: true,
      dailyReport: { select: { status: true } },
      _count: { select: { media: true } },
    },
  });
}

const assertOpenDay = (t: { dailyReport: { status: string } | null }) => {
  if (t.dailyReport && ["ACCEPTED", "REJECTED"].includes(t.dailyReport.status))
    throw Conflict("REPORT_REVIEWED", "تقرير اليوم ده اتراجع؛ مينفعش تتعدل تاسكاته");
};

/** Edit before the day's report is reviewed (title, wording, date, assignee, quantities, links). */
export async function updateTask(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "task.assign");
  const i = taskUpdateInput.parse(raw);
  return db.$transaction(async (tx) => {
    const t = await lockTask(tx, i.taskId);
    assertOpenDay(t);
    if (t.status === "CANCELLED") throw Conflict("TASK_CANCELLED", "التاسك اتلغى");
    await assertRefs(tx, t.projectId, i);
    const moves =
      (i.assigneeId && i.assigneeId !== t.assigneeId) ||
      (i.workDate && i.workDate !== t.workDate.toISOString().slice(0, 10));
    if (moves && t.dailyReportId)
      throw Conflict("TASK_IN_REPORT", "التاسك داخل تقرير يومه؛ مينفعش يتنقل لحد تاني أو يوم تاني");
    if (i.assigneeId && i.assigneeId !== t.assigneeId) {
      if (t.status !== "TODO") throw Conflict("TASK_STARTED", "التاسك بدأ؛ مينفعش يتحول لحد تاني");
      await assertAssignee(tx, t.projectId, i.assigneeId);
    }
    const { taskId, workDate, ...rest } = i;
    void taskId;
    // a moved task joins its new day's open report (refused when that day is already reviewed)
    const report = moves
      ? await openDayReport(
          tx,
          t.projectId,
          i.assigneeId ?? t.assigneeId,
          workDate ?? t.workDate.toISOString().slice(0, 10),
        )
      : null;
    await tx.task.update({
      where: { id: t.id },
      data: {
        ...rest,
        ...(workDate ? { workDate: asDbDate(workDate) } : {}),
        ...(report ? { dailyReportId: report.id } : {}),
      },
    });
    if (t.dailyReportId) await refreshFlags(tx, t.dailyReportId);
    await audit(tx, { actorId: ctx.userId, action: "task.update", entityType: "Task", entityId: t.id, after: i });
    return { taskId: t.id };
  });
}

export async function cancelTask(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "task.assign");
  const i = cancelTaskInput.parse(raw);
  return db.$transaction(async (tx) => {
    const t = await lockTask(tx, i.taskId);
    assertOpenDay(t);
    if (!canMove(t.status as TaskStatus, "CANCELLED")) throw Conflict("TASK_STATE", "مينفعش تلغي تاسك خلص");
    await tx.task.update({ where: { id: t.id }, data: { status: "CANCELLED", blockedReason: null } });
    await audit(tx, {
      actorId: ctx.userId,
      action: "task.cancel",
      entityType: "Task",
      entityId: t.id,
      after: { reason: i.reason },
    });
    return { taskId: t.id };
  });
}

/** Q4: field changes need a session of the user at the task's site on the task's day. */
async function assertWorkedThere(tx: Tx, userId: string, projectId: string, workDate: Date) {
  const s = await tx.attendanceSession.findFirst({ where: { userId, projectId, workDate }, select: { id: true } });
  if (!s) throw Conflict("NOT_CHECKED_IN", "اعمل تشيك إن في الموقع الأول");
}

/** Photos for a task: the caller's own PHOTO uploads of the same site, by id or by their clientMutationId. */
async function resolvePhotos(tx: Tx, ctx: Ctx, projectId: string, ids: string[], mutationIds: string[]) {
  if (ids.length === 0 && mutationIds.length === 0) return [];
  const rows = await tx.mediaAsset.findMany({
    where: {
      OR: [{ id: { in: ids } }, { clientMutationId: { in: mutationIds } }],
    },
    select: { id: true, uploadedById: true, projectId: true, kind: true, taskId: true },
  });
  if (rows.length !== new Set([...ids, ...mutationIds]).size)
    throw Conflict("PHOTO_NOT_UPLOADED", "فيه صورة لسه ماوصلتش؛ استنى الإرسال وحاول تاني");
  for (const r of rows)
    if (r.uploadedById !== ctx.userId || r.projectId !== projectId || r.kind !== "PHOTO")
      throw Validation("الصورة دي مش بتاعة التاسك ده", [{ message: "PHOTO_NOT_OWN" }]);
  return rows;
}

/**
 * Field transitions (start · complete · block · reopen). Lock order as reports: report key → task row (the DB trigger
 * then shares the report row). Idempotent by clientMutationId (a delayed duplicate never undoes a later change);
 * "start" only moves TODO/BLOCKED and "reopen" only DONE, anything else is a replay.
 */
export async function fieldTask(ctx: Ctx, taskId: string, raw: unknown) {
  const i: FieldTaskOp = fieldTaskOp.parse(raw);
  const head = await db.task.findUnique({
    where: { id: taskId },
    select: { projectId: true, assigneeId: true, workDate: true },
  });
  if (!head || head.assigneeId !== ctx.userId) throw NotFound("التاسك");
  assertCan(ctx, "task.complete", { projectId: head.projectId });
  return db.$transaction(async (tx) => {
    const day = head.workDate.toISOString().slice(0, 10);
    const report = await openDayReport(tx, head.projectId, head.assigneeId, day);
    const t = await lockTask(tx, taskId);
    assertOpenDay(t);
    const seen = await tx.auditLog.findFirst({
      where: {
        action: "task.status",
        entityId: t.id,
        after: { path: ["clientMutationId"], equals: i.clientMutationId },
      },
      select: { id: true },
    });
    if (seen) return { taskId: t.id, status: t.status, replay: true };
    await assertWorkedThere(tx, ctx.userId, t.projectId, t.workDate);
    const target: TaskStatus =
      i.op === "start" || i.op === "reopen" ? "IN_PROGRESS" : i.op === "block" ? "BLOCKED" : "DONE";
    const capturedAt = i.capturedAt ? new Date(i.capturedAt) : null;
    const link = !t.dailyReportId && report ? { dailyReportId: report.id } : {};
    if (i.op === "complete") {
      if (t.status === "DONE") return { taskId: t.id, status: "DONE" as const, replay: true };
      if (!canMove(t.status as TaskStatus, "DONE")) throw Conflict("TASK_STATE", "التاسك مش في حالة تسمح");
      const photos = await resolvePhotos(tx, ctx, t.projectId, i.photoIds, i.photoMutationIds);
      for (const p of photos) {
        if (p.taskId && p.taskId !== t.id) throw Validation("الصورة متربطة بتاسك تاني", [{ message: "PHOTO_LINKED" }]);
        if (!p.taskId) await tx.mediaAsset.update({ where: { id: p.id }, data: { taskId: t.id } });
      }
      const photoCount = await tx.mediaAsset.count({ where: { taskId: t.id } });
      if (t.requiresPhoto && photoCount === 0)
        throw Validation("لازم صورة واحدة على الأقل", [{ message: "PHOTO_REQUIRED" }]);
      await tx.task.update({
        where: { id: t.id },
        data: {
          status: "DONE",
          completedAt: new Date(),
          doneQty: i.doneQty ?? null,
          blockedReason: null,
          capturedAt,
          ...link,
        },
      });
    } else {
      const noop =
        (i.op === "start" && !["TODO", "BLOCKED"].includes(t.status)) ||
        (i.op === "reopen" && t.status !== "DONE") ||
        (i.op === "block" && t.status === "BLOCKED");
      if (noop) return { taskId: t.id, status: t.status, replay: true };
      if (!canMove(t.status as TaskStatus, target)) throw Conflict("TASK_STATE", "التاسك مش في حالة تسمح");
      await tx.task.update({
        where: { id: t.id },
        data: {
          status: target,
          capturedAt,
          ...link,
          ...(i.op === "start" ? { startedAt: new Date() } : {}),
          ...(i.op === "block" ? { blockedReason: i.reason } : { blockedReason: null }),
          ...(i.op === "reopen" ? { completedAt: null, doneQty: null } : {}),
        },
      });
    }
    const reportId = t.dailyReportId ?? report?.id ?? null;
    if (reportId) await refreshFlags(tx, reportId);
    await audit(tx, {
      actorId: ctx.userId,
      action: "task.status",
      entityType: "Task",
      entityId: t.id,
      before: { status: t.status },
      after: { status: target, op: i.op, clientMutationId: i.clientMutationId },
    });
    return { taskId: t.id, status: target, replay: false };
  });
}

/** Q3: an engineer adds a task for themselves at a site they are checked in today (flags the report). */
export async function addSelfTask(ctx: Ctx, raw: unknown) {
  const i = selfTaskInput.parse(raw);
  assertCan(ctx, "task.selfAdd", { projectId: i.projectId });
  const prev = await db.task.findUnique({
    where: { clientMutationId: i.clientMutationId },
    select: { id: true, createdById: true },
  });
  if (prev) {
    if (prev.createdById !== ctx.userId) throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم قبل كده");
    return { taskId: prev.id, replay: true };
  }
  const today = todayCairo();
  return db.$transaction(async (tx) => {
    await assertWorkedThere(tx, ctx.userId, i.projectId, asDbDate(today));
    const report = await openDayReport(tx, i.projectId, ctx.userId, today);
    const t = await tx.task.create({
      data: {
        projectId: i.projectId,
        assigneeId: ctx.userId,
        workDate: asDbDate(today),
        title: i.title,
        description: i.description,
        addedBySelf: true,
        clientVisible: false,
        requiresPhoto: true,
        createdById: ctx.userId,
        clientMutationId: i.clientMutationId,
        capturedAt: i.capturedAt ? new Date(i.capturedAt) : null,
        dailyReportId: report?.id ?? null,
      },
      select: { id: true },
    });
    if (report) await refreshFlags(tx, report.id);
    await audit(tx, { actorId: ctx.userId, action: "task.create", entityType: "Task", entityId: t.id, after: i });
    return { taskId: t.id, replay: false };
  });
}

// ───────── templates and recurring tasks ─────────

export async function createTemplate(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "task.assign");
  const i = templateInput.parse(raw);
  if (i.endsOn && i.endsOn < i.startsOn)
    throw Validation("تاريخ النهاية قبل البداية", [{ path: ["endsOn"], message: "PERIOD" }]);
  return db.$transaction(async (tx) => {
    await assertRefs(tx, i.projectId, {});
    if (i.assigneeId) await assertAssignee(tx, i.projectId, i.assigneeId);
    const t = await tx.taskTemplate.create({
      data: {
        projectId: i.projectId,
        assigneeId: i.assigneeId ?? null,
        title: i.title,
        clientLabel: i.clientLabel,
        description: i.description,
        recurrence: i.recurrence,
        priority: i.priority,
        requiresPhoto: i.requiresPhoto,
        startsOn: asDbDate(i.startsOn),
        endsOn: i.endsOn ? asDbDate(i.endsOn) : null,
        createdById: ctx.userId,
      },
      select: { id: true },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "task.template",
      entityType: "TaskTemplate",
      entityId: t.id,
      after: i,
    });
    return { templateId: t.id };
  });
}

export async function setTemplateActive(ctx: Ctx, templateId: string, isActive: boolean) {
  assertCan(ctx, "task.assign");
  return db.$transaction(async (tx) => {
    const t = await tx.taskTemplate.findUnique({ where: { id: templateId }, select: { id: true } });
    if (!t) throw NotFound("التاسك المتكرر");
    await tx.taskTemplate.update({ where: { id: templateId }, data: { isActive } });
    await audit(tx, {
      actorId: ctx.userId,
      action: "task.template",
      entityType: "TaskTemplate",
      entityId: templateId,
      after: { isActive },
    });
    return { templateId };
  });
}

/**
 * Creates the day's tasks from active templates on active projects (worker 00:30, and on demand when the field app
 * asks for today's tasks). Idempotent: the partial unique (template, assignee, day) absorbs repeats and races.
 */
export async function generateRecurring(workDate: string, projectId?: string) {
  const templates = await db.taskTemplate.findMany({
    where: {
      isActive: true,
      startsOn: { lte: asDbDate(workDate) },
      OR: [{ endsOn: null }, { endsOn: { gte: asDbDate(workDate) } }],
      project: { status: "ACTIVE", ...(projectId ? { id: projectId } : {}) },
    },
    select: {
      id: true,
      projectId: true,
      assigneeId: true,
      title: true,
      clientLabel: true,
      description: true,
      recurrence: true,
      priority: true,
      requiresPhoto: true,
      startsOn: true,
      endsOn: true,
      createdById: true,
      project: { select: { members: { where: { role: "SITE_ENGINEER" }, select: { userId: true } } } },
    },
  });
  const data = templates
    .filter((t) =>
      occursOn(
        { recurrence: t.recurrence, startsOn: day(t.startsOn), endsOn: t.endsOn ? day(t.endsOn) : null },
        workDate,
      ),
    )
    .flatMap((t) =>
      (t.assigneeId ? [t.assigneeId] : t.project.members.map((m) => m.userId)).map((assigneeId) => ({
        projectId: t.projectId,
        assigneeId,
        workDate: asDbDate(workDate),
        title: t.title,
        clientLabel: t.clientLabel,
        description: t.description,
        priority: t.priority,
        requiresPhoto: t.requiresPhoto,
        templateId: t.id,
        createdById: t.createdById,
      })),
    );
  if (data.length === 0) return { created: 0 };
  const reviewed = await db.dailyReport.findMany({
    where: { workDate: asDbDate(workDate), status: { in: ["ACCEPTED", "REJECTED"] } },
    select: { projectId: true, authorId: true },
  });
  const open = data.filter((x) => !reviewed.some((r) => r.projectId === x.projectId && r.authorId === x.assigneeId));
  if (open.length === 0) return { created: 0 };
  const r = await db.task.createMany({ data: open, skipDuplicates: true });
  // join the day's written or missing report (the trigger refuses a report reviewed in between)
  await db.$executeRaw`
    UPDATE "Task" t SET "dailyReportId" = d."id"
    FROM "DailyReport" d
    WHERE t."dailyReportId" IS NULL AND t."templateId" IS NOT NULL AND t."workDate" = ${asDbDate(workDate)}
      AND d."projectId" = t."projectId" AND d."authorId" = t."assigneeId" AND d."workDate" = t."workDate"
      AND d."status" IN ('SUBMITTED', 'INCOMPLETE', 'MISSING')`;
  return { created: r.count };
}

/** Staff-side guard used by pages: a scoped user may only open tasks of their own sites. */
export function assertTaskView(ctx: Ctx, projectId: string) {
  assertCan(ctx, "task.view", { projectId });
}

export { Forbidden };
