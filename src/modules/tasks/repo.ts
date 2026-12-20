/** Scoped reads for tasks and templates (field "today", project tab, cross-site planner). */
import "server-only";
import { assertCan, LIST, scopedProjectWhere, type Ctx } from "@/lib/auth/permissions";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { asDbDate, todayCairo } from "@/lib/time";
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
  });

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

/** A project's tasks for a period (project tab). */
export async function projectTasks(ctx: Ctx, projectId: string, from: string, to: string) {
  assertCan(ctx, "task.view", { projectId });
  const unit = await unitNamer();
  const rows = await db.task.findMany({
    where: {
      projectId,
      workDate: { gte: asDbDate(from), lte: asDbDate(to) },
      project: scopedProjectWhere(ctx),
      ...(ctx.role === "SITE_ENGINEER" || ctx.role === "STOREKEEPER" ? { assigneeId: ctx.userId } : {}),
    },
    select: taskSelect,
    orderBy: [{ workDate: "desc" }, ...order],
  });
  return rows.map(toRow(unit));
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
  return projects.map((p) => ({
    id: p.id,
    code: p.code,
    name: p.name,
    engineers: p.members.map((m) => m.user),
    tasks: tasks.filter((t) => t.projectId === p.id).map(toRow(unit)),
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
  return db.taskTemplate.findMany({
    where: { projectId },
    select: {
      id: true,
      title: true,
      clientLabel: true,
      recurrence: true,
      startsOn: true,
      endsOn: true,
      isActive: true,
      assignee: { select: { name: true } },
    },
    orderBy: [{ isActive: "desc" }, { createdAt: "desc" }],
  });
}
