"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import type { Ctx } from "@/lib/auth/permissions";
import { removePhoto, setPhotoCaptions } from "./photo-service";
import { estimatePrepStatus } from "./prep";
import { clientMaterialsInput, paymentIdInput, paymentInput, purchaseIdInput, purchaseInput } from "./purchases/schema";
import * as purchases from "./purchases/service";
import { clientOptions, estimateOptions, getEditor } from "./repo";
import {
  addLineInput,
  basisInput,
  bundleInput,
  createInput,
  customLineInput,
  decisionInput,
  estimateIdInput,
  headerInput,
  lineIdInput,
  overrideInput,
  paymentTermsInput,
  photoCaptionsInput,
  photoIdInput,
  refreshInput,
  renameSectionInput,
  reorderSectionsInput,
  returnInput,
  sectionIdInput,
  sectionInput,
  sectionsFromCategoriesInput,
  setClientInput,
  setQuantitiesInput,
  takeoffInput,
  templateInput,
  updateLineInput,
  versionIdInput,
  zId,
} from "./schema";
import * as svc from "./service";
import { saveTakeoff } from "./takeoff-service";

/** Mutations return the fresh editor DTO (the server is the source of truth for every total). */
const editorAfter = async (ctx: Ctx, versionId: string) => {
  revalidatePath("/estimates");
  return getEditor(ctx, versionId);
};
const lineVersion = async (lineId: string) => {
  const { db } = await import("@/lib/db");
  return (await db.estimateLine.findUniqueOrThrow({ where: { id: lineId }, select: { versionId: true } })).versionId;
};
const sectionVersion = async (sectionId: string) => {
  const { db } = await import("@/lib/db");
  return (await db.estimateSection.findUniqueOrThrow({ where: { id: sectionId }, select: { versionId: true } }))
    .versionId;
};

export const createEstimateAction = defineAction(createInput, async (ctx, i) => {
  const r = await svc.createEstimate(ctx, i);
  revalidatePath("/estimates");
  return r;
});

export const updateHeaderAction = defineAction(headerInput, async (ctx, i) => {
  await svc.updateHeader(ctx, i);
  return editorAfter(ctx, i.versionId);
});

export const setClientAction = defineAction(setClientInput.extend({ versionId: zId }), async (ctx, i) => {
  await svc.setEstimateClient(ctx, i);
  return editorAfter(ctx, i.versionId);
});

export const addSectionAction = defineAction(sectionInput, async (ctx, i) => {
  const r = await svc.addSection(ctx, i);
  return { ...r, editor: await editorAfter(ctx, i.versionId) };
});

export const addSectionsFromCategoriesAction = defineAction(sectionsFromCategoriesInput, async (ctx, i) => {
  await svc.addSectionsFromCategories(ctx, i);
  return editorAfter(ctx, i.versionId);
});

export const renameSectionAction = defineAction(renameSectionInput, async (ctx, i) => {
  await svc.renameSection(ctx, i);
  return editorAfter(ctx, await sectionVersion(i.sectionId));
});

export const reorderSectionsAction = defineAction(reorderSectionsInput, async (ctx, i) => {
  await svc.reorderSections(ctx, i);
  return editorAfter(ctx, i.versionId);
});

export const deleteSectionAction = defineAction(sectionIdInput.extend({ versionId: zId }), async (ctx, i) => {
  await svc.deleteSection(ctx, i.sectionId);
  return editorAfter(ctx, i.versionId);
});

export const addLineAction = defineAction(addLineInput, async (ctx, i) => {
  const r = await svc.addLine(ctx, i);
  return { ...r, editor: await editorAfter(ctx, i.versionId) };
});

export const addCustomLineAction = defineAction(customLineInput, async (ctx, i) => {
  const r = await svc.addCustomLine(ctx, i);
  return { ...r, editor: await editorAfter(ctx, i.versionId) };
});

export const updateLineAction = defineAction(updateLineInput, async (ctx, i) => {
  await svc.updateLine(ctx, i);
  return editorAfter(ctx, await lineVersion(i.lineId));
});

export const setQuantitiesAction = defineAction(setQuantitiesInput, async (ctx, i) => {
  await svc.setQuantities(ctx, i);
  return editorAfter(ctx, i.versionId);
});

export const deleteLineAction = defineAction(lineIdInput.extend({ versionId: zId }), async (ctx, i) => {
  await svc.deleteLine(ctx, i.lineId);
  return editorAfter(ctx, i.versionId);
});

export const duplicateLineAction = defineAction(lineIdInput, async (ctx, i) => {
  await svc.duplicateLine(ctx, i.lineId);
  return editorAfter(ctx, await lineVersion(i.lineId));
});

export const overrideLineAction = defineAction(overrideInput, async (ctx, i) => {
  await svc.overrideLinePrice(ctx, i);
  return editorAfter(ctx, await lineVersion(i.lineId));
});

export const setLineNoteAction = defineAction(
  z.object({ lineId: zId, note: z.string().max(300).nullable() }),
  async (ctx, i) => {
    await svc.setLineClientNote(ctx, i);
    return editorAfter(ctx, await lineVersion(i.lineId));
  },
);

export const setLineBasisAction = defineAction(basisInput, async (ctx, i) => {
  await svc.setLineBasis(ctx, i);
  return editorAfter(ctx, await lineVersion(i.lineId));
});

export const removePhotoAction = defineAction(photoIdInput, async (ctx, i) =>
  editorAfter(ctx, (await removePhoto(ctx, i)).versionId),
);

export const setPhotoCaptionsAction = defineAction(photoCaptionsInput, async (ctx, i) => {
  await setPhotoCaptions(ctx, i);
  return editorAfter(ctx, i.versionId);
});

export const setClientMaterialsAction = defineAction(clientMaterialsInput, async (ctx, i) => {
  await purchases.setClientMaterials(ctx, i);
  return editorAfter(ctx, await lineVersion(i.lineId));
});

export const removeZeroLinesAction = defineAction(versionIdInput, async (ctx, i) => {
  const r = await svc.removeZeroLines(ctx, i.versionId);
  return { ...r, editor: await editorAfter(ctx, i.versionId) };
});

export const saveTakeoffAction = defineAction(takeoffInput, async (ctx, i) => {
  const r = await saveTakeoff(ctx, i);
  revalidatePath("/estimates");
  return r;
});

export const savePurchaseAction = defineAction(purchaseInput, async (ctx, i) => {
  const r = await purchases.savePurchase(ctx, i);
  revalidatePath("/estimates");
  return r;
});

export const deletePurchaseAction = defineAction(purchaseIdInput, async (ctx, i) => {
  const r = await purchases.deletePurchase(ctx, i.purchaseId);
  revalidatePath("/estimates");
  return r;
});

export const addPurchasePaymentAction = defineAction(paymentInput, async (ctx, i) => {
  const r = await purchases.addPurchasePayment(ctx, i);
  revalidatePath("/estimates");
  return r;
});

export const deletePurchasePaymentAction = defineAction(paymentIdInput, async (ctx, i) => {
  const r = await purchases.deletePurchasePayment(ctx, i.paymentId);
  revalidatePath("/estimates");
  return r;
});

export const clearOverrideAction = defineAction(lineIdInput, async (ctx, i) => {
  await svc.clearOverride(ctx, i.lineId);
  return editorAfter(ctx, await lineVersion(i.lineId));
});

export const suggestBundlesAction = defineAction(lineIdInput, async (ctx, i) => svc.suggestBundles(ctx, i.lineId));

export const addBundleAction = defineAction(bundleInput, async (ctx, i) => {
  await svc.addBundle(ctx, i);
  return editorAfter(ctx, await lineVersion(i.lineId));
});

export const getDriftAction = defineAction(versionIdInput, async (ctx, i) => svc.getDrift(ctx, i.versionId));

export const refreshPricesAction = defineAction(refreshInput, async (ctx, i) => {
  const { newPrices } = await svc.refreshPrices(ctx, i);
  return { editor: await editorAfter(ctx, i.versionId), newPrices };
});

export const setPaymentTermsAction = defineAction(paymentTermsInput, async (ctx, i) => {
  await svc.setPaymentTerms(ctx, i);
  return editorAfter(ctx, i.versionId);
});

export const submitForReviewAction = defineAction(versionIdInput, async (ctx, i) => {
  await svc.submitForReview(ctx, i.versionId);
  revalidatePath("/approvals");
  return editorAfter(ctx, i.versionId);
});

export const returnToDraftAction = defineAction(returnInput, async (ctx, i) => {
  await svc.returnToDraft(ctx, i);
  revalidatePath("/approvals");
  return editorAfter(ctx, i.versionId);
});

export const sendVersionAction = defineAction(versionIdInput, async (ctx, i) => {
  await svc.sendVersion(ctx, i.versionId);
  return editorAfter(ctx, i.versionId);
});

export const createNextVersionAction = defineAction(estimateIdInput, async (ctx, i) => {
  const r = await svc.createNextVersion(ctx, i.estimateId);
  revalidatePath("/estimates");
  return r;
});

export const recordDecisionAction = defineAction(decisionInput, async (ctx, i) => {
  await svc.recordClientDecision(ctx, i);
  return editorAfter(ctx, i.versionId);
});

export const saveTemplateAction = defineAction(templateInput, async (ctx, i) => {
  const r = await svc.saveAsTemplate(ctx, i);
  revalidatePath("/estimates/templates");
  return r;
});

export const deleteTemplateAction = defineAction(z.object({ templateId: zId }), async (ctx, i) => {
  const r = await svc.deleteTemplate(ctx, i.templateId);
  revalidatePath("/estimates/templates");
  return r;
});

export const clientOptionsAction = defineAction(z.object({ q: z.string().max(100) }), async (ctx, i) =>
  (await clientOptions(ctx, i.q)).map((c) => ({ id: c.id, label: c.name, hint: c.code })),
);

export const estimateOptionsAction = defineAction(z.object({ q: z.string().max(100) }), async (ctx, i) =>
  estimateOptions(ctx, i.q),
);

export const prepStatusAction = defineAction(z.object({ clientId: zId }), async (ctx, i) =>
  estimatePrepStatus(ctx, i.clientId),
);
