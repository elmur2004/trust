/**
 * STOCK_VARIANCE (over-plan receipt / transfer in) and PURCHASE_REQUEST approvals. Run inside decide()'s
 * transaction (ApprovalRequest locked first), then the stock lock order of ./core.ts.
 */
import { audit } from "@/lib/audit";
import type { Tx } from "@/lib/db";
import { Conflict, NotFound } from "@/lib/errors";
import { D } from "@/lib/money";
import { registerApproval } from "@/modules/approvals/registry";
import { lockIncoming, postPendingIncoming, rejectPendingInTx } from "./core";

async function lockVariance(tx: Tx, varianceId: string) {
  const rows = await tx.$queryRaw<{ id: string; movementId: string; status: string; overQty: string }[]>`
    SELECT "id", "movementId", "status"::text AS "status", "overQty"::text AS "overQty"
    FROM "VarianceRequest" WHERE "id" = ${varianceId} FOR UPDATE`;
  const v = rows[0];
  if (!v) throw NotFound("طلب الزيادة");
  if (v.status !== "PENDING") throw Conflict("VARIANCE_DECIDED", "طلب الزيادة اتقرر قبل كده");
  return v;
}

const projectHref = (data: unknown, tab = "store") => {
  const d = (data ?? {}) as { projectId?: string };
  return d.projectId ? `/projects/${d.projectId}/${tab}` : "/inventory";
};

registerApproval("STOCK_VARIANCE", {
  steps: [{ role: "MANAGER" }],
  permission: "stock.approveVariance",
  href: (req) => projectHref(req.data, "store?tab=movements"),
  // a movement cannot be "returned for changes": the engineer records a new one
  returnable: false,
  onApproved: async (tx, ctx, req) => {
    const v = await lockVariance(tx, req.subjectId);
    // movements (OUT before IN) → balance → plan → project
    const m = await lockIncoming(tx, v.movementId);
    const over = await postPendingIncoming(tx, ctx.userId, m, { varianceId: v.id, approvedOverQty: D(v.overQty) });
    await tx.varianceRequest.update({
      where: { id: v.id },
      data: { status: "APPROVED", decidedAt: new Date(), decidedById: ctx.userId },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "stock.variance.approve",
      entityType: "VarianceRequest",
      entityId: v.id,
      after: { movementId: m.id, planIncrease: over },
    });
  },
  onRejected: async (tx, ctx, req, comment) => {
    const v = await lockVariance(tx, req.subjectId);
    const m = await lockIncoming(tx, v.movementId);
    await rejectPendingInTx(tx, ctx.userId, m, comment);
    await tx.varianceRequest.update({
      where: { id: v.id },
      data: { status: "REJECTED", decidedAt: new Date(), decidedById: ctx.userId, decisionNote: comment },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "stock.variance.reject",
      entityType: "VarianceRequest",
      entityId: v.id,
      after: { movementId: m.id, comment },
    });
  },
});

async function lockPurchaseRequest(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<{ id: string; status: string }[]>`
    SELECT "id", "status"::text AS "status" FROM "PurchaseRequest" WHERE "id" = ${id} FOR UPDATE`;
  if (!rows[0]) throw NotFound("طلب الشراء");
  if (rows[0].status !== "PENDING") throw Conflict("REQUEST_DECIDED", "الطلب ده اتقرر قبل كده");
}

registerApproval("PURCHASE_REQUEST", {
  steps: [{ role: "MANAGER" }],
  permission: "purchase.approve",
  href: (req) => projectHref(req.data, "store?tab=requests"),
  onApproved: async (tx, ctx, req) => {
    await lockPurchaseRequest(tx, req.subjectId);
    await tx.purchaseRequest.update({
      where: { id: req.subjectId },
      data: { status: "APPROVED", decidedAt: new Date(), decidedById: ctx.userId },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "purchase.decision",
      entityType: "PurchaseRequest",
      entityId: req.subjectId,
      after: { status: "APPROVED" },
    });
  },
  onRejected: async (tx, ctx, req, comment, returned) => {
    await lockPurchaseRequest(tx, req.subjectId);
    if (returned) {
      // back to the requester: still pending, with the comment, and no open approval until they send it again
      await tx.purchaseRequest.update({ where: { id: req.subjectId }, data: { decisionNote: comment } });
      await audit(tx, {
        actorId: ctx.userId,
        action: "purchase.decision",
        entityType: "PurchaseRequest",
        entityId: req.subjectId,
        after: { status: "RETURNED", comment },
      });
      return;
    }
    await tx.purchaseRequest.update({
      where: { id: req.subjectId },
      data: { status: "REJECTED", decidedAt: new Date(), decidedById: ctx.userId, decisionNote: comment },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "purchase.decision",
      entityType: "PurchaseRequest",
      entityId: req.subjectId,
      after: { status: "REJECTED", comment },
    });
  },
});
