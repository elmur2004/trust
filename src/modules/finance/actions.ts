"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import * as svc from "./service";

const zId = z.string().min(1).max(64);
const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: "INVALID_DATE" });

const refresh = (id: string) => {
  revalidatePath("/finance", "layout");
  revalidatePath(`/finance/invoices/${id}`);
  revalidatePath("/quotations", "layout");
};

export const issueInvoiceAction = defineAction(
  z.object({ invoiceId: zId, issueDate: zDate.nullish(), dueDate: zDate.nullish() }),
  async (ctx, i) => {
    const r = await svc.issueInvoice(ctx, i);
    refresh(i.invoiceId);
    return r;
  },
);

export const reinvoiceQuotationAction = defineAction(z.object({ quotationId: zId }), async (ctx, i) => {
  const r = await svc.reinvoiceQuotation(ctx, i);
  refresh(r.invoiceId);
  return r;
});

export const updateDraftInvoiceAction = defineAction(
  z.object({ invoiceId: zId, dueDate: zDate.nullable() }),
  async (ctx, i) => {
    const r = await svc.updateDraftInvoice(ctx, i);
    refresh(i.invoiceId);
    return r;
  },
);

export const deleteDraftInvoiceAction = defineAction(z.object({ invoiceId: zId }), async (ctx, i) => {
  const r = await svc.deleteDraftInvoice(ctx, i.invoiceId);
  revalidatePath("/finance", "layout");
  return r;
});

// ───────── phase 7: payments, invoices from milestones, voids, portal lock ─────────

const money = z.string().min(1).max(20);
const reason = z.string().max(500);
const refreshAll = () => {
  revalidatePath("/finance", "layout");
  revalidatePath("/projects", "layout");
};

const splitInput = z.array(z.object({ invoiceId: zId, amount: money })).max(50);

export const recordPaymentAction = defineAction(
  z.object({
    clientId: zId,
    amount: money,
    method: z.enum(["CASH", "BANK_TRANSFER", "INSTAPAY", "CHEQUE", "ONLINE"]),
    reference: z.string().max(120).nullish(),
    receivedAt: zDate,
    receiptAssetId: zId.nullish(),
    allocations: splitInput.nullish(),
    clientMutationId: z.string().uuid(),
  }),
  async (ctx, i) => {
    const { recordPayment } = await import("./payments");
    const r = await recordPayment(ctx, i);
    refreshAll();
    return r;
  },
);

export const voidPaymentAction = defineAction(z.object({ paymentId: zId, reason }), async (ctx, i) => {
  const { voidPayment } = await import("./payments");
  const r = await voidPayment(ctx, i);
  refreshAll();
  return r;
});

export const allocateCreditAction = defineAction(
  z.object({ paymentId: zId, allocations: splitInput.nullish() }),
  async (ctx, i) => {
    const { allocateCredit } = await import("./payments");
    const r = await allocateCredit(ctx, i);
    refreshAll();
    return r;
  },
);

export const milestoneInvoiceAction = defineAction(z.object({ milestoneId: zId }), async (ctx, i) => {
  const { createMilestoneInvoice } = await import("./payments");
  const r = await createMilestoneInvoice(ctx, i);
  refreshAll();
  return r;
});

export const manualInvoiceAction = defineAction(
  z.object({
    projectId: zId,
    dueDate: zDate.nullish(),
    lines: z
      .array(z.object({ description: z.string().max(300), qty: z.string().max(20), unitPrice: z.string().max(20) }))
      .min(1)
      .max(50),
  }),
  async (ctx, i) => {
    const { createManualInvoice } = await import("./payments");
    const r = await createManualInvoice(ctx, i);
    refreshAll();
    return r;
  },
);

export const voidInvoiceAction = defineAction(z.object({ invoiceId: zId, reason }), async (ctx, i) => {
  const { voidInvoice } = await import("./payments");
  const r = await voidInvoice(ctx, i);
  refreshAll();
  return r;
});

export const lockPortalAction = defineAction(
  z.object({
    projectId: zId,
    invoiceId: zId,
    suggestionId: zId.nullish(),
    reason: reason.nullish(),
    message: z.string().max(500).nullish(),
    postCard: z.boolean(),
  }),
  async (ctx, i) => {
    const { lockPortal } = await import("./lock");
    const r = await lockPortal(ctx, i);
    refreshAll();
    return r;
  },
);

export const unlockPortalAction = defineAction(z.object({ projectId: zId, reason }), async (ctx, i) => {
  const { unlockPortal } = await import("./lock");
  const r = await unlockPortal(ctx, i);
  refreshAll();
  return r;
});

export const overrideAction = defineAction(z.object({ projectId: zId, until: zDate.nullable() }), async (ctx, i) => {
  const { setOverride } = await import("./lock");
  const r = await setOverride(ctx, i);
  refreshAll();
  return r;
});

export const dismissSuggestionAction = defineAction(z.object({ suggestionId: zId, reason }), async (ctx, i) => {
  const { dismissSuggestion } = await import("./lock");
  const r = await dismissSuggestion(ctx, i);
  refreshAll();
  return r;
});

export const evaluateLocksAction = defineAction(z.object({}), async (ctx) => {
  const { assertCan } = await import("@/lib/auth/permissions");
  assertCan(ctx, "portal.lock");
  const { evaluateAll } = await import("./lock");
  const r = await evaluateAll();
  refreshAll();
  return r;
});

// ───────── receipts, requests, the payment plan ─────────

export const searchPaymentClientsAction = defineAction(z.object({ q: z.string().max(80) }), async (ctx, i) => {
  const { searchPaymentClients } = await import("./repo");
  return searchPaymentClients(ctx, i.q);
});

export const clientMoneyAction = defineAction(z.object({ clientId: zId }), async (ctx, i) => {
  const { clientMoney } = await import("./repo");
  return clientMoney(ctx, i.clientId);
});

export const attachReceiptAction = defineAction(z.object({ paymentId: zId, receiptAssetId: zId }), async (ctx, i) => {
  const { attachPaymentReceipt } = await import("./payments");
  const r = await attachPaymentReceipt(ctx, i);
  refreshAll();
  return r;
});

export const applyCreditAction = defineAction(z.object({ invoiceId: zId }), async (ctx, i) => {
  const { applyCreditToInvoice } = await import("./payments");
  const r = await applyCreditToInvoice(ctx, i);
  refreshAll();
  return r;
});

export const requestPaymentAction = defineAction(z.object({ invoiceId: zId }), async (ctx, i) => {
  const { requestPayment } = await import("./payments");
  const r = await requestPayment(ctx, i);
  refreshAll();
  return r;
});

export const saveMilestoneAction = defineAction(
  z.object({
    projectId: zId,
    milestoneId: zId.nullish(),
    label: z.string().max(120),
    amount: money,
    dueDate: zDate.nullish(),
  }),
  async (ctx, i) => {
    const { saveMilestone } = await import("./milestones");
    const r = await saveMilestone(ctx, i);
    refreshAll();
    return r;
  },
);

export const deleteMilestoneAction = defineAction(z.object({ milestoneId: zId }), async (ctx, i) => {
  const { deleteMilestone } = await import("./milestones");
  const r = await deleteMilestone(ctx, i);
  refreshAll();
  return r;
});
