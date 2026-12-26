"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import { hideClientFile } from "@/modules/media/service";
import {
  activityInput,
  cancelVisitInput,
  clientInput,
  completeVisitInput,
  moveStageInput,
  nextActionInput,
  visitInput,
  zId,
} from "./schema";
import * as svc from "./service";

const refresh = (clientId?: string) => {
  revalidatePath("/clients");
  revalidatePath("/visits");
  if (clientId) revalidatePath(`/clients/${clientId}`);
};

export const createClientAction = defineAction(clientInput, async (ctx, i) => {
  const r = await svc.createClient(ctx, i);
  refresh();
  return r;
});

export const updateClientAction = defineAction(clientInput.extend({ id: zId }), async (ctx, i) => {
  const r = await svc.updateClient(ctx, i);
  refresh(i.id);
  return r;
});

export const hideClientFileAction = defineAction(z.object({ mediaId: zId }), async (ctx, i) => {
  const r = await hideClientFile(ctx, i.mediaId);
  refresh(r.clientId);
  return r;
});

export const moveStageAction = defineAction(moveStageInput, async (ctx, i) => {
  const r = await svc.moveStage(ctx, i);
  refresh(i.clientId);
  return r;
});

export const setNextActionAction = defineAction(nextActionInput, async (ctx, i) => {
  const r = await svc.setNextAction(ctx, i);
  refresh(i.clientId);
  return r;
});

export const completeNextActionAction = defineAction(z.object({ clientId: zId }), async (ctx, i) => {
  const r = await svc.completeNextAction(ctx, i);
  refresh(i.clientId);
  return r;
});

export const addActivityAction = defineAction(activityInput, async (ctx, i) => {
  const r = await svc.addActivity(ctx, i);
  refresh(i.clientId);
  return r;
});

export const scheduleVisitAction = defineAction(visitInput, async (ctx, i) => {
  const r = await svc.scheduleVisit(ctx, i);
  refresh(i.clientId);
  return r;
});

export const completeVisitAction = defineAction(
  completeVisitInput.extend({ clientId: zId.optional() }),
  async (ctx, i) => {
    const r = await svc.completeVisit(ctx, i);
    refresh(i.clientId);
    return r;
  },
);

export const cancelVisitAction = defineAction(cancelVisitInput.extend({ clientId: zId.optional() }), async (ctx, i) => {
  const r = await svc.cancelVisit(ctx, i);
  refresh(i.clientId);
  return r;
});
