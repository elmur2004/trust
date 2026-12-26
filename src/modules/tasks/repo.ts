/** Scoped reads for tasks and templates (field "today", project tab, cross-site planner). */
import "server-only";
import { assertCan, LIST, scopedProjectWhere, type Ctx } from "@/lib/auth/permissions";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { addDays, asDbDate, dateOnly, todayCairo } from "@/lib/time";
import { nextOccurrence, readChecklist, type ChecklistItem } from "./rules";
import { generateRecurring } from "./service";
import { unitNamer } from "@/modules/catalog/units";

const taskSelect = {
  id: true,
  projectId: true,
  title: true,
  clientLabel: true,
  description: true,
  priority: true,
  status: true,
  blockedReason: true,
  expectedQty: true,
  doneQty: true,
  requiresPhoto: true,
  addedBySelf: true,
  workDate: true,
  completedAt: true,
  clientVisible: true,
  estimateLineId: true,
  contractorId: true,
  checklist: true,
  estimateLine: { select: { descriptionSnapshotAr: true, unitSnapshot: true } },
  contractor: { select: { name: true } },
  assignee: { select: { id: true, name: true } },
  dailyReport: { select: { status: true } },
  _count: { select: { media: true } },
} as const;

export type TaskRow = {
  id: string;
  projectId: string;
  title: string;
  clientLabel: string | null;
  description: string | null;
  priority: number;
  status: "TODO" | "IN_PROGRESS" | "DONE" | "BLOCKED" | "CANCELLED";
  blockedReason: string | null;
  expectedQty: string | null;
  doneQty: string | null;
  requiresPhoto: boolean;
  addedBySelf: boolean;
  workDate: string;
  lineLabel: string | null;
  unit: string | null;
  contractor: string | null;
  assignee: { id: string; name: string };
  photos: number;
  locked: boolean;
  clientVisible: boolean;
  estimateLineId: string | null;
  contractorId: string | null;
  checklist: ChecklistItem[];
  /** The day this unfinished task was carried to (a copy was made). */
  movedTo: string | null;
};

type Raw = Prisma.TaskGetPayload<{ select: typeof taskSelect }>;

const toRow =
  (unit: (code: string) => string) =>
  (t: Raw): TaskRow => ({
    id: t.id,
    projectId: t.projectId,
    title: t.title,
    clientLabel: t.clientLabel,
    description: t.description,
    priority: t.priority,
    status: t.status,
    blockedReason: t.blockedReason,
    expectedQty: t.expectedQty?.toString() ?? null,
    doneQty: t.doneQty?.toString() ?? null,
    requiresPhoto: t.requiresPhoto,
    addedBySelf: t.addedBySelf,
    workDate: t.workDate.toISOString().slice(0, 10),
    lineLabel: t.estimateLine?.descriptionSnapshotAr ?? null,
    unit: t.estimateLine ? unit(t.estimateLine.unitSnapshot) : null,
    contractor: t.contractor?.name ?? null,
    assignee: t.assignee,
    photos: t._count.media,
    locked: !!t.dailyReport && ["ACCEPTED", "REJECTED"].includes(t.dailyReport.status),
    clientVisible: t.clientVisible,
    estimateLineId: t.estimateLineId,
    contractorId: t.contractorId,
    checklist: readChecklist(t.checklist),
    movedTo: null,
  });

/** Marks the tasks that were carried to another day (their copy carries `move:<id>`). */
async function withMoves(rows: TaskRow[]) {
  const copies = await db.task.findMany({
    where: { clientMutationId: { in: rows.map((r) => `move:${r.id}`) } },
    select: { clientMutationId: true, workDate: true },
  });
  const to = new Map(copies.map((c) => [c.clientMutationId!.slice(5), dateOnly(c.workDate)]));
  return rows.map((r) => ({ ...r, movedTo: to.get(r.id) ?? null }));
}

const order = [{ status: "asc" as const }, { priority: "asc" as const }, { createdAt: "asc" as const }];

/**
 * Field "التاسكات": today's tasks per site the user is checked in at (Q4). Sites of the user without a session
 * today come back as locked cards (no task details before check-in).
 */
export async function fieldTasksToday(ctx: Ctx) {
  assertCan(ctx, "task.complete", LIST);
  const unit = await unitNamer();
  const today = todayCairo();
  const sessions = await db.attendanceSession.findMany({
    where: { userId: ctx.userId, workDate: asDbDate(today) },
    select: { projectId: true, checkOutAt: true, project: { select: { name: true, code: true } } },
    orderBy: { checkInAt: "asc" },
  });
  const projectIds = [...new Set(sessions.map((s) => s.projectId))];
  for (const p of projectIds) await generateRecurring(today, p);
  const tasks = projectIds.length
    ? await db.task.findMany({
        where: {
          assigneeId: ctx.userId,
          workDate: asDbDate(today),
          projectId: { in: projectIds },
          status: { not: "CANCELLED" },
        },
        select: taskSelect,
        orderBy: order,
      })
    : [];
  const reports = await db.dailyReport.findMany({
    where: { authorId: ctx.userId, workDate: asDbDate(today), projectId: { in: projectIds } },
    select: { projectId: true, status: true },
  });
  const pending = await db.task.count({
    where: {
      assigneeId: ctx.userId,
      workDate: asDbDate(today),
      status: { not: "CANCELLED" },
      projectId: { notIn: projectIds },
    },
  });
  return {
    workDate: today,
    sites: projectIds.map((pid) => {
      const s = sessions.find((x) => x.projectId === pid)!;
      return {
        projectId: pid,
        name: s.project.name,
        code: s.project.code,
        open: sessions.some((x) => x.projectId === pid && !x.checkOutAt),
        report: reports.find((r) => r.projectId === pid)?.status ?? null,
        tasks: tasks.filter((t) => t.projectId === pid).map(toRow(unit)),
      };
    }),
    /** Tasks waiting at sites the user has not checked in at today (count only). */
    waitingElsewhere: pending,
  };
}

/** A project's tasks from a day on (project tab: with no `to`, everything planned ahead too). */
export async function projectTasks(ctx: Ctx, projectId: string, from: string, to?: string) {
  assertCan(ctx, "task.view", { projectId });
  const unit = await unitNamer();
  const rows = await db.task.findMany({
    where: {
      projectId,
      workDate: { gte: asDbDate(from), ...(to ? { lte: asDbDate(to) } : {}) },
      project: scopedProjectWhere(ctx),
      ...(ctx.role === "SITE_ENGINEER" || ctx.role === "STOREKEEPER" ? { assigneeId: ctx.userId } : {}),
    },
    select: taskSelect,
    orderBy: [{ workDate: "desc" }, ...order],
  });
  return withMoves(rows.map(toRow(unit)));
}

/** Cross-site planner for one day (owner/manager/accountant): every active site with its tasks. */
export async function plannerDay(ctx: Ctx, workDate: string) {
  assertCan(ctx, "task.view", LIST);
  const unit = await unitNamer();
  const projects = await db.project.findMany({
    where: { status: { in: ["ACTIVE", "PLANNED"] }, ...scopedProjectWhere(ctx) },
    select: {
      id: true,
      code: true,
      name: true,
      members: { where: { role: "SITE_ENGINEER" }, select: { user: { select: { id: true, name: true } } } },
    },
    orderBy: { code: "asc" },
  });
  const tasks = await db.task.findMany({
    where: {
      workDate: asDbDate(workDate),
      projectId: { in: projects.map((p) => p.id) },
      ...(ctx.role === "SITE_ENGINEER" || ctx.role === "STOREKEEPER" ? { assigneeId: ctx.userId } : {}),
    },
    select: taskSelect,
    orderBy: order,
  });
  const rows = await withMoves(tasks.map(toRow(unit)));
  return projects.map((p) => ({
    id: p.id,
    code: p.code,
    name: p.name,
    engineers: p.members.map((m) => m.user),
    tasks: rows.filter((t) => t.projectId === p.id),
  }));
}

/** Options for the assign form of one project: engineers, storekeepers, accepted estimate lines, contractors. */
export async function assignOptions(ctx: Ctx, projectId: string) {
  assertCan(ctx, "task.assign");
  const unit = await unitNamer();
  const p = await db.project.findUniqueOrThrow({
    where: { id: projectId },
    select: {
      acceptedVersionId: true,
      members: { where: { role: "SITE_ENGINEER" }, select: { user: { select: { id: true, name: true } } } },
      contractorAssignments: { select: { contractor: { select: { id: true, name: true } }, trade: true } },
    },
  });
  const storekeepers = await db.user.findMany({
    where: { role: "STOREKEEPER", banned: false },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const lines = p.acceptedVersionId
    ? await db.estimateLine.findMany({
        where: { versionId: p.acceptedVersionId },
        select: { id: true, descriptionSnapshotAr: true, qty: true, unitSnapshot: true },
        orderBy: { sortOrder: "asc" },
        take: 400,
      })
    : [];
  return {
    assignees: [...p.members.map((m) => m.user), ...storekeepers],
    lines: lines.map((l) => ({
      id: l.id,
      label: l.descriptionSnapshotAr,
      qty: l.qty.toString(),
      unit: unit(l.unitSnapshot),
    })),
    contractors: [
      ...new Map(p.contractorAssignments.map((a) => [a.contractor.id, { ...a.contractor, trade: a.trade }])).values(),
    ],
  };
}

export async function projectTemplates(ctx: Ctx, projectId: string) {
  assertCan(ctx, "task.view", { projectId });
  const today = todayCairo();
  const rows = await db.taskTemplate.findMany({
    where: { projectId },
    select: {
      id: true,
      title: true,
      clientLabel: true,
      description: true,
      priority: true,
      requiresPhoto: true,
      checklist: true,
      recurrence: true,
      startsOn: true,
      endsOn: true,
      isActive: true,
      assigneeId: true,
      assignee: { select: { name: true } },
      tasks: { where: { workDate: asDbDate(today) }, select: { id: true }, take: 1 },
    },
    orderBy: [{ isActive: "desc" }, { createdAt: "desc" }],
  });
  return rows.map(({ tasks, assignee, ...t }) => {
    const startsOn = dateOnly(t.startsOn);
    const endsOn = t.endsOn ? dateOnly(t.endsOn) : null;
    return {
      ...t,
      startsOn,
      endsOn,
      assignee: assignee?.name ?? null,
      checklist: readChecklist(t.checklist).map((x) => x.text),
      // today's task already exists: the next one is after it
      nextRun: t.isActive
        ? nextOccurrence({ recurrence: t.recurrence, startsOn, endsOn }, tasks.length ? addDays(today, 1) : today)
        : null,
    };
  });
}
export type TemplateRow = Awaited<ReturnType<typeof projectTemplates>>[number];
