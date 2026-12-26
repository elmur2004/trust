/**
 * Generic approvals engine: one open request per subject (partial unique index), ordered role steps,
 * decide → hook in the same transaction → audit → notify. Rejections and returns need a comment.
 */
import "server-only";
import type { ApprovalSubject, Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx, type Role } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, Forbidden, NotFound, Validation } from "@/lib/errors";
import { notifyRoles, notifyUsers } from "@/modules/notifications/service";
import "./handlers";
import { registry } from "./registry";

const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "P2002";

/** Opens a request (or returns the open one for the subject). Call inside the subject's transaction. */
export async function requestApproval(
  tx: Tx,
  ctx: Ctx,
  input: {
    subjectType: ApprovalSubject;
    subjectId: string;
    summary: string;
    data?: Prisma.InputJsonValue;
    projectId?: string | null;
  },
) {
  const handler = registry[input.subjectType];
  if (!handler) throw new Error(`no approval handler for ${input.subjectType}`);
  const open = await tx.approvalRequest.findFirst({
    where: { subjectType: input.subjectType, subjectId: input.subjectId, status: "PENDING" },
    select: { id: true },
  });
  if (open) return { id: open.id, created: false };
  try {
    const req = await tx.approvalRequest.create({
      data: {
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        summary: input.summary,
        data: input.data,
        projectId: input.projectId ?? null,
        requestedById: ctx.userId,
        steps: { create: handler.steps.map((s, i) => ({ stepNo: i + 1, requiredRole: s.role })) },
      },
      select: { id: true },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "approval.request",
      entityType: "ApprovalRequest",
      entityId: req.id,
      after: input,
    });
    await notifyRoles(
      tx,
      [handler.steps[0]!.role],
      { type: "approval.requested", title: input.summary, url: "/approvals", data: { requestId: req.id } },
      { exceptUserId: ctx.userId },
    );
    return { id: req.id, created: true };
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    throw Conflict("APPROVAL_OPEN", "في طلب موافقة مفتوح للموضوع ده");
  }
}

/** Closes the open request of a subject without a decision (the requester withdrew it). */
export async function cancelOpen(tx: Tx, ctx: Ctx, subjectType: ApprovalSubject, subjectId: string) {
  const open = await tx.approvalRequest.findFirst({
    where: { subjectType, subjectId, status: "PENDING" },
    select: { id: true },
  });
  if (!open) return null;
  await tx.approvalRequest.update({ where: { id: open.id }, data: { status: "CANCELLED", closedAt: new Date() } });
  await audit(tx, { actorId: ctx.userId, action: "approval.cancel", entityType: "ApprovalRequest", entityId: open.id });
  return open.id;
}

export type Decision = "APPROVED" | "REJECTED" | "RETURNED";

export async function decide(ctx: Ctx, input: { requestId: string; decision: Decision; comment?: string | null }) {
  assertCan(ctx, "approvals.view");
  const comment = input.comment?.trim() || null;
  if (input.decision !== "APPROVED" && !comment)
    throw Validation("اكتب سبب الرفض أو المطلوب تعديله", [{ message: "COMMENT_REQUIRED" }]);
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "ApprovalRequest" WHERE "id" = ${input.requestId} FOR UPDATE`;
    if (rows.length === 0) throw NotFound("طلب الموافقة");
    const req = await tx.approvalRequest.findUniqueOrThrow({
      where: { id: input.requestId },
      include: { steps: { orderBy: { stepNo: "asc" } } },
    });
    if (req.status !== "PENDING") throw Conflict("APPROVAL_CLOSED", "طلب الموافقة اتقفل قبل كده");
    const handler = registry[req.subjectType];
    if (!handler) throw new Error(`no approval handler for ${req.subjectType}`);
    assertCan(ctx, handler.permission);
    if (input.decision === "RETURNED" && handler.returnable === false)
      throw Validation("الطلب ده مينفعش يرجع للتعديل؛ وافق أو ارفض", [{ message: "RETURN_NOT_ALLOWED" }]);
    const step = req.steps.find((s) => s.stepNo === req.currentStep);
    if (!step) throw Conflict("APPROVAL_CLOSED", "طلب الموافقة اتقفل قبل كده");
    if (ctx.role !== "OWNER" && ctx.role !== (step.requiredRole as Role)) throw Forbidden();

    await tx.approvalStep.update({
      where: { id: step.id },
      data: { decidedById: ctx.userId, decision: input.decision, comment, decidedAt: new Date() },
    });
    const row = {
      id: req.id,
      subjectType: req.subjectType,
      subjectId: req.subjectId,
      requestedById: req.requestedById,
      projectId: req.projectId,
      data: req.data,
    };
    const last = req.currentStep >= req.steps.length;
    if (input.decision === "APPROVED" && !last) {
      await tx.approvalRequest.update({ where: { id: req.id }, data: { currentStep: req.currentStep + 1 } });
      const next = req.steps.find((s) => s.stepNo === req.currentStep + 1)!;
      await notifyRoles(tx, [next.requiredRole as Role], {
        type: "approval.requested",
        title: req.summary,
        url: "/approvals",
      });
    } else {
      await tx.approvalRequest.update({
        where: { id: req.id },
        data: { status: input.decision === "APPROVED" ? "APPROVED" : "REJECTED", closedAt: new Date() },
      });
      if (input.decision === "APPROVED") await handler.onApproved(tx, ctx, row);
      else await handler.onRejected(tx, ctx, row, comment!, input.decision === "RETURNED");
      await notifyUsers(tx, [req.requestedById], {
        type: "approval.decided",
        title: req.summary,
        body: comment,
        url: handler.href(row),
        data: { decision: input.decision },
      });
    }
    await audit(tx, {
      actorId: ctx.userId,
      action: "approval.decide",
      entityType: "ApprovalRequest",
      entityId: req.id,
      after: {
        decision: input.decision,
        comment,
        step: req.currentStep,
        subjectType: req.subjectType,
        subjectId: req.subjectId,
      },
    });
    return { status: input.decision === "APPROVED" && !last ? "PENDING" : input.decision };
  });
}
