/**
 * Tasks (docs/modules/07-tasks-daily-reports.md "Tasks"; defaults docs/plans/phase-6.md Q1–Q5).
 * Writes only here, in transactions, audited. The DB freezes tasks of reviewed reports and refuses deletes.
 */
import "server-only";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { audit } from "@/lib/audit";
import { db, type Tx } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { Conflict, Forbidden, isDomainError, NotFound, Validation } from "@/lib/errors";
import { addDays, asDbDate, todayCairo } from "@/lib/time";
import { siteEngineersWhere, stillWorksWhere } from "@/modules/employees/present";
import { lockReportKey, openDayReport, refreshFlags } from "@/modules/reports/core";
import { tellAssignee } from "./notify";
import { canMove, mergeChecklist, occursOn, readChecklist, takesTasks, type TaskStatus } from "./rules";
import {
  bulkTaskInput,
  cancelTaskInput,
  fieldTaskOp,
  moveTaskInput,
  selfTaskInput,
  taskInput,
  taskUpdateInput,
  templateInput,
  templateUpdateInput,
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
  if (!takesTasks(p.status)) throw Conflict("PROJECT_NOT_ACTIVE", "المشروع مش شغال؛ مينفعش تتضاف له تاسكات");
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

const newChecklist = (texts: string[]) => (texts.length ? mergeChecklist([], texts) : undefined);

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
  checklist: newChecklist(i.checklist),
  createdById: ctx.userId,
});

async function assignOne(tx: Tx, ctx: Ctx, i: TaskInput) {
  await assertRefs(tx, i.projectId, i);
  await assertAssignee(tx, i.projectId, i.assigneeId);
  const report = await openDayReport(tx, i.projectId, i.assigneeId, i.workDate);
  const t = await tx.task.create({
    data: { ...createData(ctx, i), dailyReportId: report?.id ?? null },
    select: { id: true },
  });
  if (report) await refreshFlags(tx, report.id);
  await audit(tx, { actorId: ctx.userId, action: "task.create", entityType: "Task", entityId: t.id, after: i });
  await tellAssignee(tx, ctx.userId, i, "assigned");
  return t.id;
}

/** Owner/manager assigns one task (Q1). */
export async function createTask(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "task.assign");
  const i = taskInput.parse(raw);
  return db.$transaction(async (tx) => ({ taskId: await assignOne(tx, ctx, i) }));
}

/**
 * The same task on several sites / for several engineers. One row per pair, each on its own: a refused pair is
 * returned with its reason instead of cancelling the others.
 */
export async function bulkAssign(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "task.assign");
  const { targets, ...shared } = bulkTaskInput.parse(raw);
  const taskIds: string[] = [];
  const refused: { projectId: string; assigneeId: string; code: string }[] = [];
  for (const target of targets) {
    try {
      taskIds.push(await db.$transaction((tx) => assignOne(tx, ctx, { ...shared, ...target })));
    } catch (e) {
      if (!isDomainError(e)) throw e;
      const detail = Array.isArray(e.details) ? (e.details[0] as { message?: string } | undefined)?.message : null;
      refused.push({ ...target, code: detail ?? e.code });
    }
  }
  return { taskIds, refused };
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
      title: true,
      clientLabel: true,
      clientVisible: true,
      description: true,
      priority: true,
      estimateLineId: true,
      contractorId: true,
      expectedQty: true,
      checklist: true,
      templateId: true,
      dailyReport: { select: { status: true } },
      _count: { select: { media: true } },
    },
  });
}

const assertOpenDay = (t: { dailyReport: { status: string } | null }) => {
  if (t.dailyReport && ["ACCEPTED", "REJECTED"].includes(t.dailyReport.status))
    throw Conflict("REPORT_REVIEWED", "تقرير اليوم ده اتراجع؛ مينفعش تتعدل تاسكاته");
};

type Locked = Awaited<ReturnType<typeof lockTask>>;

/** Lock order is report key → task row: the keys of the days a change touches, in one fixed order. */
async function lockDays(tx: Tx, keys: [projectId: string, assigneeId: string, workDate: string][]) {
  const sorted = [...new Map(keys.map((k) => [k.join(":"), k])).entries()].sort(([a], [b]) => a.localeCompare(b));
  for (const [, k] of sorted) await lockReportKey(tx, ...k);
}

/**
 * A new row standing in for a task that cannot move itself: it is part of a written report, or it came from a
 * recurring template (moving it would free the day's slot and the generator would create it again).
 */
async function copyTask(
  tx: Tx,
  ctx: Ctx,
  t: Locked,
  patch: Partial<Prisma.TaskUncheckedCreateInput> & { assigneeId: string; workDate: Date },
) {
  const report = await openDayReport(tx, t.projectId, patch.assigneeId, day(patch.workDate));
  const list = readChecklist(t.checklist);
  const copy = await tx.task.create({
    data: {
      projectId: t.projectId,
      title: t.title,
      clientLabel: t.clientLabel,
      clientVisible: t.clientVisible,
      description: t.description,
      priority: t.priority,
      estimateLineId: t.estimateLineId,
      contractorId: t.contractorId,
      expectedQty: t.expectedQty,
      requiresPhoto: t.requiresPhoto,
      checklist: list.length ? list : undefined,
      createdById: ctx.userId,
      dailyReportId: report?.id ?? null,
      ...patch,
    },
    select: { id: true },
  });
  if (report) await refreshFlags(tx, report.id);
  // a template task that is in no report is replaced; a reported one stays as the record of its day
  if (t.templateId && !t.dailyReportId)
    await tx.task.update({ where: { id: t.id }, data: { status: "CANCELLED", blockedReason: null } });
  return copy.id;
}

/** Edit any field while the task is not done, cancelled or reviewed. */
export async function updateTask(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "task.assign");
  const i = taskUpdateInput.parse(raw);
  return db.$transaction(async (tx) => {
    const head = await tx.task.findUnique({
      where: { id: i.taskId },
      select: { projectId: true, assigneeId: true, workDate: true },
    });
    if (!head) throw NotFound("التاسك");
    await lockDays(tx, [
      [head.projectId, head.assigneeId, day(head.workDate)],
      [head.projectId, i.assigneeId, i.workDate],
    ]);
    const t = await lockTask(tx, i.taskId);
    assertOpenDay(t);
    if (t.status === "CANCELLED") throw Conflict("TASK_CANCELLED", "التاسك اتلغى");
    if (t.status === "DONE") throw Conflict("TASK_STATE", "التاسك خلص");
    // a link that did not change stays, even when the accepted estimate has a newer version since
    await assertRefs(tx, t.projectId, {
      estimateLineId: i.estimateLineId === t.estimateLineId ? null : i.estimateLineId,
      contractorId: i.contractorId === t.contractorId ? null : i.contractorId,
    });
    const reassigned = i.assigneeId !== t.assigneeId;
    const moves = reassigned || i.workDate !== day(t.workDate);
    if (moves && t.dailyReportId)
      throw Conflict("TASK_IN_REPORT", "التاسك داخل تقرير يومه؛ مينفعش يتنقل لحد تاني أو يوم تاني");
    if (reassigned) {
      if (t.status !== "TODO") throw Conflict("TASK_STARTED", "التاسك بدأ؛ مينفعش يتحول لحد تاني");
      await assertAssignee(tx, t.projectId, i.assigneeId);
    }
    const { taskId: _, workDate, checklist, ...rest } = i;
    const list = mergeChecklist(readChecklist(t.checklist), checklist);
    const data = {
      ...rest,
      estimateLineId: i.estimateLineId ?? null,
      contractorId: i.contractorId ?? null,
      expectedQty: i.expectedQty ?? null,
      checklist: list.length ? list : Prisma.DbNull,
      workDate: asDbDate(workDate),
    };
    let taskId = t.id;
    if (moves && t.templateId) {
      taskId = await copyTask(tx, ctx, t, { ...data, checklist: list.length ? list : undefined });
    } else {
      // a moved task joins its new day's open report (refused when that day is already reviewed)
      const report = moves ? await openDayReport(tx, t.projectId, i.assigneeId, workDate) : null;
      await tx.task.update({ where: { id: t.id }, data: { ...data, ...(report ? { dailyReportId: report.id } : {}) } });
      const reportId = t.dailyReportId ?? report?.id;
      if (reportId) await refreshFlags(tx, reportId);
    }
    await audit(tx, { actorId: ctx.userId, action: "task.update", entityType: "Task", entityId: t.id, after: i });
    if (moves) {
      const seen = { projectId: t.projectId, assigneeId: i.assigneeId, workDate, title: i.title };
      await tellAssignee(tx, ctx.userId, seen, reassigned ? "assigned" : "moved");
    }
    return { taskId };
  });
}

/**
 * One tap for an unfinished task: it becomes tomorrow's. A task already in a written report (reviewed or not) stays
 * there as that day's record and tomorrow gets a copy. Repeating the tap changes nothing.
 */
export async function moveToTomorrow(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "task.assign");
  const { taskId } = moveTaskInput.parse(raw);
  const today = todayCairo();
  const tomorrow = addDays(today, 1);
  return db.$transaction(async (tx) => {
    const head = await tx.task.findUnique({
      where: { id: taskId },
      select: { projectId: true, assigneeId: true, workDate: true },
    });
    if (!head) throw NotFound("التاسك");
    await lockDays(tx, [
      [head.projectId, head.assigneeId, day(head.workDate)],
      [head.projectId, head.assigneeId, tomorrow],
    ]);
    const t = await lockTask(tx, taskId);
    const marker = `move:${t.id}`;
    const already = await tx.task.findUnique({ where: { clientMutationId: marker }, select: { id: true } });
    if (already) return { taskId: already.id, copied: true };
    if (t.status === "CANCELLED") throw Conflict("TASK_CANCELLED", "التاسك اتلغى");
    if (t.status === "DONE") throw Conflict("TASK_STATE", "التاسك خلص");
    if (day(t.workDate) >= tomorrow) return { taskId: t.id, copied: false };
    await assertRefs(tx, t.projectId, {});
    await assertAssignee(tx, t.projectId, t.assigneeId);
    const copied = !!t.dailyReportId || !!t.templateId;
    let id = t.id;
    if (copied) {
      id = await copyTask(tx, ctx, t, {
        assigneeId: t.assigneeId,
        workDate: asDbDate(tomorrow),
        clientMutationId: marker,
      });
    } else {
      const report = await openDayReport(tx, t.projectId, t.assigneeId, tomorrow);
      await tx.task.update({
        where: { id: t.id },
        data: {
          workDate: asDbDate(tomorrow),
          ...(t.status === "BLOCKED" ? { status: "TODO", blockedReason: null } : {}),
          ...(report ? { dailyReportId: report.id } : {}),
        },
      });
      if (report) await refreshFlags(tx, report.id);
    }
    await audit(tx, {
      actorId: ctx.userId,
      action: "task.move",
      entityType: "Task",
      entityId: t.id,
      before: { workDate: day(t.workDate) },
      after: { workDate: tomorrow, taskId: id },
    });
    const seen = { projectId: t.projectId, assigneeId: t.assigneeId, workDate: tomorrow, title: t.title };
    await tellAssignee(tx, ctx.userId, seen, "moved");
    return { taskId: id, copied };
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
        action: { in: ["task.status", "task.check"] },
        entityId: t.id,
        after: { path: ["clientMutationId"], equals: i.clientMutationId },
      },
      select: { id: true },
    });
    if (seen) return { taskId: t.id, status: t.status, replay: true };
    await assertWorkedThere(tx, ctx.userId, t.projectId, t.workDate);
    if (i.op === "check") {
      if (t.status === "DONE" || t.status === "CANCELLED") throw Conflict("TASK_STATE", "التاسك مش مفتوح");
      const list = readChecklist(t.checklist);
      const at = list[i.index]?.text === i.text ? i.index : list.findIndex((x) => x.text === i.text);
      if (at < 0) throw Conflict("CHECKLIST_CHANGED", "بنود التاسك اتغيرت؛ افتحه تاني");
      list[at] = { text: i.text, done: i.done };
      await tx.task.update({ where: { id: t.id }, data: { checklist: list } });
      await audit(tx, {
        actorId: ctx.userId,
        action: "task.check",
        entityType: "Task",
        entityId: t.id,
        after: { text: i.text, done: i.done, clientMutationId: i.clientMutationId },
      });
      return { taskId: t.id, status: t.status, replay: false };
    }
    const target: TaskStatus =
      i.op === "start" || i.op === "reopen" ? "IN_PROGRESS" : i.op === "block" ? "BLOCKED" : "DONE";
    const capturedAt = i.capturedAt ? new Date(i.capturedAt) : null;
    const link = !t.dailyReportId && report ? { dailyReportId: report.id } : {};
    if (i.op === "complete") {
      if (t.status === "DONE") return { taskId: t.id, status: "DONE" as const, replay: true };
      if (!canMove(t.status as TaskStatus, "DONE")) throw Conflict("TASK_STATE", "التاسك مش في حالة تسمح");
      if (!i.openChecklistOk && readChecklist(t.checklist).some((x) => !x.done))
        throw Validation("فيه بنود لسه في التاسك", [{ message: "CHECKLIST_OPEN" }]);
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

const templateData = (i: Omit<ReturnType<typeof templateInput.parse>, "projectId">) => ({
  assigneeId: i.assigneeId ?? null,
  title: i.title,
  clientLabel: i.clientLabel,
  description: i.description,
  recurrence: i.recurrence,
  priority: i.priority,
  requiresPhoto: i.requiresPhoto,
  startsOn: asDbDate(i.startsOn),
  endsOn: i.endsOn ? asDbDate(i.endsOn) : null,
});

async function assertTemplate(tx: Tx, projectId: string, i: { assigneeId?: string | null }) {
  await assertRefs(tx, projectId, {});
  if (i.assigneeId) await assertAssignee(tx, projectId, i.assigneeId);
}

function assertPeriod(i: { startsOn: string; endsOn?: string | null }) {
  if (i.endsOn && i.endsOn < i.startsOn)
    throw Validation("تاريخ النهاية قبل البداية", [{ path: ["endsOn"], message: "PERIOD" }]);
}

export async function createTemplate(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "task.assign");
  const i = templateInput.parse(raw);
  assertPeriod(i);
  return db.$transaction(async (tx) => {
    await assertTemplate(tx, i.projectId, i);
    const t = await tx.taskTemplate.create({
      data: {
        ...templateData(i),
        projectId: i.projectId,
        checklist: i.checklist.length ? i.checklist.map((text) => ({ text })) : undefined,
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

/** Changes what the template creates from now on; tasks it already created stay as they are. */
export async function updateTemplate(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "task.assign");
  const i = templateUpdateInput.parse(raw);
  assertPeriod(i);
  return db.$transaction(async (tx) => {
    const t = await tx.taskTemplate.findUnique({ where: { id: i.templateId }, select: { projectId: true } });
    if (!t) throw NotFound("التاسك المتكرر");
    await assertTemplate(tx, t.projectId, i);
    await tx.taskTemplate.update({
      where: { id: i.templateId },
      data: {
        ...templateData(i),
        checklist: i.checklist.length ? i.checklist.map((text) => ({ text })) : Prisma.DbNull,
      },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "task.template",
      entityType: "TaskTemplate",
      entityId: i.templateId,
      after: i,
    });
    return { templateId: i.templateId };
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
      checklist: true,
      startsOn: true,
      endsOn: true,
      createdById: true,
      project: { select: { members: { where: siteEngineersWhere(workDate), select: { userId: true } } } },
    },
  });
  // a fixed assignee who left, or can no longer work that site, is treated as none: the site's engineers get it
  const named = await db.user.findMany({
    where: {
      id: { in: templates.flatMap((t) => (t.assigneeId ? [t.assigneeId] : [])) },
      role: { in: ["SITE_ENGINEER", "STOREKEEPER"] },
      ...stillWorksWhere(workDate),
    },
    select: { id: true },
  });
  const working = new Set(named.map((u) => u.id));
  const data = templates
    .filter((t) =>
      occursOn(
        { recurrence: t.recurrence, startsOn: day(t.startsOn), endsOn: t.endsOn ? day(t.endsOn) : null },
        workDate,
      ),
    )
    .flatMap((t) =>
      (t.assigneeId && working.has(t.assigneeId) ? [t.assigneeId] : t.project.members.map((m) => m.userId)).map(
        (assigneeId) => ({
          projectId: t.projectId,
          assigneeId,
          workDate: asDbDate(workDate),
          title: t.title,
          clientLabel: t.clientLabel,
          description: t.description,
          priority: t.priority,
          requiresPhoto: t.requiresPhoto,
          checklist: readChecklist(t.checklist).length ? readChecklist(t.checklist) : undefined,
          templateId: t.id,
          createdById: t.createdById,
        }),
      ),
    );
  if (data.length === 0) return { created: 0 };
  const reviewed = await db.dailyReport.findMany({
    where: { workDate: asDbDate(workDate), status: { in: ["ACCEPTED", "REJECTED"] } },
    select: { projectId: true, authorId: true },
  });
  const open = data.filter((x) => !reviewed.some((r) => r.projectId === x.projectId && r.authorId === x.assigneeId));
  if (open.length === 0) return { created: 0 };
  const r = await db.task.createMany({ data: open, skipDuplicates: true });
  // join the day's written or missing report (the trigger refuses a report reviewed in between); a cancelled task
  // cannot be updated at all, and one refused row would fail the whole statement (and the engineer's "today")
  const site = projectId ? Prisma.sql`AND t."projectId" = ${projectId}` : Prisma.empty;
  await db.$executeRaw`
    UPDATE "Task" t SET "dailyReportId" = d."id"
    FROM "DailyReport" d
    WHERE t."dailyReportId" IS NULL AND t."templateId" IS NOT NULL AND t."workDate" = ${asDbDate(workDate)}
      AND t."status" <> 'CANCELLED' ${site}
      AND d."projectId" = t."projectId" AND d."authorId" = t."assigneeId" AND d."workDate" = t."workDate"
      AND d."status" IN ('SUBMITTED', 'INCOMPLETE', 'MISSING')`;
  return { created: r.count };
}

/** Staff-side guard used by pages: a scoped user may only open tasks of their own sites. */
export function assertTaskView(ctx: Ctx, projectId: string) {
  assertCan(ctx, "task.view", { projectId });
}

export { Forbidden };
