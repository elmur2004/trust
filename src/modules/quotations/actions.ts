"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import { getQuotation } from "./repo";
import {
  createQuotationInput,
  decisionInput,
  headerInput,
  lineIdInput,
  lineInput,
  quotationIdInput,
  serviceInput,
  updateLineInput,
  zId,
} from "./schema";
import * as svc from "./service";

const refresh = (id?: string) => {
  revalidatePath("/quotations");
  revalidatePath("/clients", "layout");
  if (id) revalidatePath(`/quotations/${id}`);
};

export const saveServiceAction = defineAction(serviceInput, async (ctx, i) => {
  const r = await svc.saveService(ctx, i);
  revalidatePath("/settings/services");
  return r;
});

export const setServiceActiveAction = defineAction(z.object({ id: zId, active: z.boolean() }), async (ctx, i) => {
  const r = await svc.setServiceActive(ctx, i);
  revalidatePath("/settings/services");
  return r;
});

export const createQuotationAction = defineAction(createQuotationInput, async (ctx, i) => {
  const r = await svc.createQuotation(ctx, i);
  refresh();
  return r;
});

export const updateQuotationHeaderAction = defineAction(headerInput, async (ctx, i) => {
  await svc.updateQuotationHeader(ctx, i);
  refresh(i.quotationId);
  return getQuotation(ctx, i.quotationId);
});

export const addQuotationLineAction = defineAction(lineInput, async (ctx, i) => {
  await svc.addQuotationLine(ctx, i);
  refresh(i.quotationId);
  return getQuotation(ctx, i.quotationId);
});

export const updateQuotationLineAction = defineAction(updateLineInput.extend({ quotationId: zId }), async (ctx, i) => {
  await svc.updateQuotationLine(ctx, i);
  refresh(i.quotationId);
  return getQuotation(ctx, i.quotationId);
});

export const deleteQuotationLineAction = defineAction(lineIdInput.extend({ quotationId: zId }), async (ctx, i) => {
  await svc.deleteQuotationLine(ctx, i.lineId, i.quotationId);
  refresh(i.quotationId);
  return getQuotation(ctx, i.quotationId);
});

export const sendQuotationAction = defineAction(quotationIdInput, async (ctx, i) => {
  await svc.sendQuotation(ctx, i.quotationId);
  refresh();
  revalidatePath("/quotations/[id]", "page"); // the original it replaced changed too
  return getQuotation(ctx, i.quotationId);
});

export const discardQuotationAction = defineAction(quotationIdInput, async (ctx, i) => {
  await svc.discardQuotation(ctx, i.quotationId);
  refresh(i.quotationId);
  return getQuotation(ctx, i.quotationId);
});

export const quotationDecisionAction = defineAction(decisionInput, async (ctx, i) => {
  const r = await svc.recordQuotationDecision(ctx, i);
  refresh(i.quotationId);
  revalidatePath("/finance", "layout");
  return { ...r, quotation: await getQuotation(ctx, i.quotationId) };
});

export const duplicateQuotationAction = defineAction(quotationIdInput, async (ctx, i) => {
  const r = await svc.duplicateQuotation(ctx, i.quotationId);
  refresh();
  return r;
});
