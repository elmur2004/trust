"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import * as co from "./change-orders";
import * as contractors from "./contractors";
import { catalogItemOptions } from "./work-repo";
import {
  assignmentInput,
  cancelProjectInput,
  changeOrderDecisionInput,
  changeOrderHeaderInput,
  changeOrderLineInput,
  contractorPaymentInput,
  createChangeOrderInput,
  createProjectInput,
  endAssignmentInput,
  linkPlanInput,
  memberInput,
  setStatusInput,
  updateChangeOrderLineInput,
  updateProjectInput,
  voidPaymentInput,
} from "./schema";
import * as svc from "./service";

const id = z.string().min(1).max(64);
const refresh = (projectId?: string) => {
  revalidatePath("/projects");
  if (projectId) revalidatePath(`/projects/${projectId}`, "layout");
};

export const createProjectAction = defineAction(createProjectInput, async (ctx, i) => {
  const r = await svc.createProject(ctx, i);
  refresh();
  return r;
});

export const updateProjectAction = defineAction(updateProjectInput, async (ctx, i) => {
  const r = await svc.updateProject(ctx, i);
  refresh(i.projectId);
  return r;
});

export const setProjectStatusAction = defineAction(setStatusInput, async (ctx, i) => {
  const r = await svc.setProjectStatus(ctx, i);
  refresh(i.projectId);
  revalidatePath("/clients", "layout");
  return r;
});

export const cancelProjectAction = defineAction(cancelProjectInput, async (ctx, i) => {
  const r = await svc.cancelProject(ctx, i);
  refresh(i.projectId);
  revalidatePath("/clients", "layout");
  return r;
});

export const addMemberAction = defineAction(memberInput, async (ctx, i) => {
  const r = await svc.addMember(ctx, i);
  refresh(i.projectId);
  return r;
});

export const removeMemberAction = defineAction(z.object({ projectId: id, userId: id }), async (ctx, i) => {
  const r = await svc.removeMember(ctx, i);
  refresh(i.projectId);
  return r;
});

export const linkPlanAction = defineAction(linkPlanInput, async (ctx, i) => {
  const r = await svc.linkPlanFromVersion(ctx, i);
  refresh(i.projectId);
  return r;
});

// ── change orders ──
const coRefresh = (projectId: string, coId?: string) => {
  revalidatePath(`/projects/${projectId}/change-orders`);
  if (coId) revalidatePath(`/projects/${projectId}/change-orders/${coId}`);
  revalidatePath(`/projects/${projectId}/store`);
};

export const createChangeOrderAction = defineAction(createChangeOrderInput, async (ctx, i) => {
  const r = await co.createChangeOrder(ctx, i);
  coRefresh(i.projectId);
  return r;
});

const withProject = z.object({ projectId: id });

export const updateChangeOrderHeaderAction = defineAction(changeOrderHeaderInput.and(withProject), async (ctx, i) => {
  const r = await co.updateChangeOrderHeader(ctx, i);
  coRefresh(i.projectId, i.changeOrderId);
  return r;
});

export const addChangeOrderLineAction = defineAction(changeOrderLineInput.and(withProject), async (ctx, i) => {
  const r = await co.addChangeOrderLine(ctx, i);
  coRefresh(i.projectId, i.changeOrderId);
  return r;
});

export const updateChangeOrderLineAction = defineAction(
  updateChangeOrderLineInput.and(withProject).and(z.object({ changeOrderId: id })),
  async (ctx, i) => {
    const r = await co.updateChangeOrderLine(ctx, i);
    coRefresh(i.projectId, i.changeOrderId);
    return r;
  },
);

export const deleteChangeOrderLineAction = defineAction(
  z.object({ lineId: id, projectId: id, changeOrderId: id }),
  async (ctx, i) => {
    const r = await co.deleteChangeOrderLine(ctx, i.lineId, { changeOrderId: i.changeOrderId, projectId: i.projectId });
    coRefresh(i.projectId, i.changeOrderId);
    return r;
  },
);

const coStep = z.object({ changeOrderId: id, projectId: id, step: z.enum(["submit", "withdraw", "cancel", "delete"]) });

export const changeOrderStepAction = defineAction(coStep, async (ctx, i) => {
  const r =
    i.step === "submit"
      ? await co.submitChangeOrder(ctx, i.changeOrderId, i.projectId)
      : i.step === "withdraw"
        ? await co.withdrawChangeOrder(ctx, i.changeOrderId, i.projectId)
        : i.step === "cancel"
          ? await co.cancelChangeOrder(ctx, i.changeOrderId, i.projectId)
          : await co.deleteDraftChangeOrder(ctx, i.changeOrderId, i.projectId);
  coRefresh(i.projectId, i.changeOrderId);
  return r;
});

export const changeOrderDecisionAction = defineAction(changeOrderDecisionInput.and(withProject), async (ctx, i) => {
  const r = await co.recordChangeOrderDecision(ctx, i);
  coRefresh(i.projectId, i.changeOrderId);
  return r;
});

export const searchCatalogItemsAction = defineAction(z.object({ q: z.string().max(100) }), (ctx, i) =>
  catalogItemOptions(ctx, i.q),
);

// ── contractors ──
const ctrRefresh = (projectId: string) => revalidatePath(`/projects/${projectId}/contractors`);

export const assignContractorAction = defineAction(assignmentInput, async (ctx, i) => {
  const r = await contractors.assignContractor(ctx, i);
  ctrRefresh(i.projectId);
  return r;
});

export const endAssignmentAction = defineAction(endAssignmentInput.and(withProject), async (ctx, i) => {
  const r = await contractors.endAssignment(ctx, i);
  ctrRefresh(i.projectId);
  return r;
});

export const recordContractorPaymentAction = defineAction(contractorPaymentInput, async (ctx, i) => {
  const r = await contractors.recordContractorPayment(ctx, i);
  ctrRefresh(i.projectId);
  return r;
});

export const voidContractorPaymentAction = defineAction(voidPaymentInput.and(withProject), async (ctx, i) => {
  const r = await contractors.voidContractorPayment(ctx, i);
  ctrRefresh(i.projectId);
  return r;
});
