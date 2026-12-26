"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import * as ot from "./overtime";
import * as svc from "./service";

const id = z.string().min(1).max(64);
const refresh = () => revalidatePath("/payroll", "layout");
/** The services parse their own input; actions pass it through (zod there owns the rules). */
const any = z.record(z.string(), z.unknown());

const wrap = <R>(fn: (ctx: Parameters<typeof svc.computeRun>[0], i: Record<string, unknown>) => Promise<R>) =>
  defineAction(any, async (ctx, i) => {
    const r = await fn(ctx, i);
    refresh();
    return r;
  });

export const createRunAction = defineAction(
  z.object({ year: z.number().int(), month: z.number().int() }),
  async (ctx, i) => {
    const r = await svc.createRun(ctx, i);
    await svc.computeRun(ctx, { runId: r.runId });
    refresh();
    return r;
  },
);
export const computeRunAction = defineAction(z.object({ runId: id }), async (ctx, i) => {
  const r = await svc.computeRun(ctx, i);
  refresh();
  return { payslips: r.payslips, revision: r.revision };
});
export const accountantReviewAction = wrap(svc.accountantReview);
export const managerReviewAction = wrap(svc.managerReview);
export const ownerApproveAction = wrap((ctx, i) => svc.ownerApprove(ctx, i));
export const sendBackAction = wrap(svc.sendBack);
export const lockRunAction = wrap((ctx, i) => svc.lockRunNow(ctx, i));
export const markPaidAction = wrap(svc.markPaid);
export const addManualLineAction = wrap(svc.addManualLine);
export const removeManualLineAction = wrap(svc.removeManualLine);
export const setCustodyDeductionAction = wrap(svc.setCustodyDeduction);
export const addCommentAction = wrap(svc.addComment);
export const resolveCommentAction = wrap(svc.resolveComment);
export const resolveDisputeAction = wrap(svc.resolveDispute);
export const savePolicyAction = defineAction(any, async (ctx, i) => {
  const r = await svc.savePolicy(ctx, i);
  revalidatePath("/settings/payroll");
  return r;
});
export const requestOvertimeAction = wrap(ot.requestOvertime);
export const decideOvertimeAction = wrap(ot.decideOvertime);
export const cancelOvertimeAction = wrap(ot.cancelOvertime);
export const deleteRunAction = wrap(svc.deleteRun);
/** The office's own-payslip screen: the same service the field outbox posts to. */
export const openDisputeAction = wrap((ctx, i) => svc.openDispute(ctx, i));
