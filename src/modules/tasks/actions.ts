"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import {
  bulkTaskInput,
  cancelTaskInput,
  moveTaskInput,
  taskInput,
  taskUpdateInput,
  templateInput,
  templateUpdateInput,
} from "./schema";
import * as svc from "./service";

const refresh = (projectId?: string) => {
  revalidatePath("/tasks");
  if (projectId) revalidatePath(`/projects/${projectId}/tasks`);
};

export const createTaskAction = defineAction(taskInput, async (ctx, i) => {
  const r = await svc.createTask(ctx, i);
  refresh(i.projectId);
  return r;
});

const projectHint = { projectId: z.string().max(64) };

export const updateTaskAction = defineAction(taskUpdateInput.extend(projectHint), async (ctx, i) => {
  const r = await svc.updateTask(ctx, i);
  refresh(i.projectId);
  return r;
});

export const moveTaskAction = defineAction(moveTaskInput.extend(projectHint), async (ctx, i) => {
  const r = await svc.moveToTomorrow(ctx, i);
  refresh(i.projectId);
  return r;
});

export const bulkAssignAction = defineAction(bulkTaskInput, async (ctx, i) => {
  const r = await svc.bulkAssign(ctx, i);
  refresh();
  for (const t of i.targets) revalidatePath(`/projects/${t.projectId}/tasks`);
  return r;
});

export const updateTemplateAction = defineAction(templateUpdateInput.extend(projectHint), async (ctx, i) => {
  const r = await svc.updateTemplate(ctx, i);
  refresh(i.projectId);
  return r;
});

export const cancelTaskAction = defineAction(
  cancelTaskInput.extend({ projectId: z.string().max(64).optional() }),
  async (ctx, i) => {
    const r = await svc.cancelTask(ctx, i);
    refresh(i.projectId);
    return r;
  },
);

export const createTemplateAction = defineAction(templateInput, async (ctx, i) => {
  const r = await svc.createTemplate(ctx, i);
  refresh(i.projectId);
  return r;
});

export const setTemplateActiveAction = defineAction(
  z.object({ templateId: z.string().min(1).max(64), isActive: z.boolean(), projectId: z.string().max(64) }),
  async (ctx, i) => {
    const r = await svc.setTemplateActive(ctx, i.templateId, i.isActive);
    refresh(i.projectId);
    return r;
  },
);
