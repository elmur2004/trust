"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import { materialOptions } from "./repo";
import {
  movementInput,
  purchaseRequestInput,
  rejectTransferInput,
  resubmitRequestInput,
  reverseInput,
  transferInput,
  confirmTransferInput,
} from "./schema";
import * as svc from "./service";

const id = z.string().min(1).max(64);
const refresh = (...projectIds: string[]) => {
  for (const p of projectIds) revalidatePath(`/projects/${p}`, "layout");
  revalidatePath("/inventory");
  revalidatePath("/approvals");
};

export const postMovementAction = defineAction(movementInput, async (ctx, i) => {
  const r = await svc.postMovement(ctx, i);
  refresh(i.projectId);
  return r;
});

export const reverseMovementAction = defineAction(reverseInput.and(z.object({ projectId: id })), async (ctx, i) => {
  const r = await svc.reverseMovement(ctx, i);
  refresh(i.projectId);
  return r;
});

export const createTransferAction = defineAction(transferInput, async (ctx, i) => {
  const r = await svc.createTransfer(ctx, i);
  refresh(i.fromProjectId, i.toProjectId);
  return r;
});

export const confirmTransferAction = defineAction(
  confirmTransferInput.and(z.object({ projectId: id })),
  async (ctx, i) => {
    const r = await svc.confirmTransferIn(ctx, i);
    refresh(i.projectId);
    return r;
  },
);

export const rejectTransferAction = defineAction(
  rejectTransferInput.and(z.object({ projectId: id })),
  async (ctx, i) => {
    const r = await svc.rejectTransferIn(ctx, i);
    refresh(i.projectId);
    return r;
  },
);

export const createPurchaseRequestAction = defineAction(purchaseRequestInput, async (ctx, i) => {
  const r = await svc.createPurchaseRequest(ctx, i);
  refresh(i.projectId);
  return r;
});

export const cancelPurchaseRequestAction = defineAction(z.object({ requestId: id, projectId: id }), async (ctx, i) => {
  const r = await svc.cancelPurchaseRequest(ctx, i.requestId);
  refresh(i.projectId);
  return r;
});

export const resubmitPurchaseRequestAction = defineAction(resubmitRequestInput, async (ctx, i) => {
  const r = await svc.resubmitPurchaseRequest(ctx, i);
  refresh(i.projectId);
  return r;
});

export const searchMaterialsAction = defineAction(
  z.object({ projectId: id, q: z.string().max(100).optional() }),
  (ctx, i) => materialOptions(ctx, i.projectId, i.q),
);
