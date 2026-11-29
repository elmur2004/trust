"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import { cancelTaskInput, taskInput, templateInput } from "./schema";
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
