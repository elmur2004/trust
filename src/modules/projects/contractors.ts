/**
 * Contractors on site (docs/modules/05-projects-inventory.md "Contractors on site"). Assignments: contractor.assign
 * (O, M). Payments: contractor.pay (O, A) → ProjectCostEntry(LABOR); a void posts the cancelling entry
 * (reversesEntryId, DB-checked). Payments are never edited or deleted (trigger).
 */
import "server-only";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, NotFound, Validation } from "@/lib/errors";
import { D, signedMoney } from "@/lib/money";
import { asDbDate, cairoTimeToUtc, todayCairo } from "@/lib/time";
import {
  assignmentInput,
  contractorPaymentInput,
  endAssignmentInput,
  voidPaymentInput,
  type AssignmentInput,
  type ContractorPaymentInput,
} from "./schema";
import { isEnded } from "./status";

async function activeContractor(tx: Tx, contractorId: string) {
  const c = await tx.contractor.findUnique({ where: { id: contractorId }, select: { isActive: true, name: true } });
  if (!c?.isActive) throw Validation("المقاول مؤرشف أو مش موجود", [{ message: "INACTIVE_REFERENCE" }]);
  return c;
}

/** Anything but cash leaves a paper trail: the payer's own upload, used for one payment only. */
async function checkReceipt(
  tx: Tx,
  ctx: Ctx,
  i: { projectId: string; method: string; receiptAssetId?: string | null },
) {
  const field = ["receiptAssetId"];
  if (!i.receiptAssetId) {
    if (i.method !== "CASH")
      throw Validation("صوّر إيصال الدفع؛ لازم لأي دفعة مش كاش", [
        { path: field, message: "CONTRACTOR_RECEIPT_REQUIRED" },
      ]);
    return null;
  }
  // the lock makes two payments naming the same receipt take turns
  await tx.$queryRaw`SELECT "id" FROM "MediaAsset" WHERE "id" = ${i.receiptAssetId} FOR UPDATE`;
  const m = await tx.mediaAsset.findUnique({
    where: { id: i.receiptAssetId },
    select: { kind: true, uploadedById: true, projectId: true, clientId: true, siteVisitId: true },
  });
  const used = await tx.contractorPayment.count({ where: { receiptAssetId: i.receiptAssetId, voidedAt: null } });
  const elsewhere = !!m && (!!m.clientId || !!m.siteVisitId || (!!m.projectId && m.projectId !== i.projectId));
  if (!m || m.kind !== "RECEIPT" || m.uploadedById !== ctx.userId || elsewhere || used)
    throw Validation("صورة الإيصال مش صالحة", [{ path: field, message: "RECEIPT_INVALID" }]);
  return i.receiptAssetId;
}

async function openProject(tx: Tx, projectId: string) {
  const rows = await tx.$queryRaw<{ status: string }[]>`
    SELECT "status"::text AS "status" FROM "Project" WHERE "id" = ${projectId} FOR SHARE`;
  if (!rows[0]) throw NotFound("المشروع");
  return rows[0].status;
}

export async function assignContractor(ctx: Ctx, raw: AssignmentInput) {
  assertCan(ctx, "contractor.assign");
  const i = assignmentInput.parse(raw);
  return db.$transaction(async (tx) => {
    const status = await openProject(tx, i.projectId);
    if (isEnded(status)) throw Conflict("PROJECT_CLOSED", "المشروع مقفول");
    await activeContractor(tx, i.contractorId);
    const a = await tx.contractorAssignment.create({
      data: {
        projectId: i.projectId,
        contractorId: i.contractorId,
        trade: i.trade,
        basis: i.basis,
        agreedRate: i.basis === "LUMPSUM" ? null : i.agreedRate,
        agreedTotal: i.basis === "LUMPSUM" ? i.agreedTotal : null,
        retentionPct: i.retentionPct ?? "0",
        startedAt: i.startedAt ? asDbDate(i.startedAt) : null,
        note: i.note,
        createdById: ctx.userId,
      },
      select: { id: true },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "contractor.assign",
      entityType: "ContractorAssignment",
      entityId: a.id,
      after: i,
    });
    return { assignmentId: a.id };
  });
}

export async function endAssignment(ctx: Ctx, raw: { assignmentId: string; endedAt: string; projectId?: string }) {
  assertCan(ctx, "contractor.assign");
  const i = endAssignmentInput.parse(raw);
  return db.$transaction(async (tx) => {
    const a = await tx.contractorAssignment.findUnique({
      where: { id: i.assignmentId },
      select: { startedAt: true, endedAt: true, projectId: true },
    });
    if (!a || (raw.projectId && a.projectId !== raw.projectId)) throw NotFound("التعيين");
    if (a.endedAt) throw Conflict("ASSIGNMENT_ENDED", "التعيين ده خلص قبل كده");
    if (a.startedAt && asDbDate(i.endedAt) < a.startedAt)
      throw Validation("تاريخ النهاية قبل البداية", [{ message: "END_BEFORE_START" }]);
    await tx.contractorAssignment.update({ where: { id: i.assignmentId }, data: { endedAt: asDbDate(i.endedAt) } });
    await audit(tx, {
      actorId: ctx.userId,
      action: "contractor.assign",
      entityType: "ContractorAssignment",
      entityId: i.assignmentId,
      after: { endedAt: i.endedAt },
    });
    return { ok: true };
  });
}

export async function recordContractorPayment(ctx: Ctx, raw: ContractorPaymentInput) {
  assertCan(ctx, "contractor.pay");
  const i = contractorPaymentInput.parse(raw);
  if (i.paidAt > todayCairo()) throw Validation("تاريخ الدفع بعد النهارده", [{ message: "DATE_IN_FUTURE" }]);
  const replay = async () => {
    if (!i.clientMutationId) return null;
    const p = await db.contractorPayment.findUnique({
      where: { clientMutationId: i.clientMutationId },
      select: {
        id: true,
        projectId: true,
        contractorId: true,
        amount: true,
        method: true,
        paidAt: true,
        createdById: true,
        receiptAssetId: true,
      },
    });
    if (!p) return null;
    if (
      p.createdById !== ctx.userId ||
      p.projectId !== i.projectId ||
      p.contractorId !== i.contractorId ||
      !D(p.amount.toString()).eq(D(i.amount)) ||
      p.method !== i.method ||
      p.receiptAssetId !== (i.receiptAssetId ?? null) ||
      p.paidAt.getTime() !== cairoTimeToUtc(i.paidAt, "12:00").getTime()
    )
      throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم لدفعة تانية");
    return { paymentId: p.id, replay: true };
  };
  const prev = await replay();
  if (prev) return prev;
  return db
    .$transaction(async (tx) => {
      const status = await openProject(tx, i.projectId);
      if (isEnded(status)) throw Conflict("PROJECT_CLOSED", "المشروع مقفول");
      await activeContractor(tx, i.contractorId);
      const assigned = await tx.contractorAssignment.count({
        where: { projectId: i.projectId, contractorId: i.contractorId },
      });
      if (!assigned) throw Validation("المقاول مش متعيّن على المشروع ده", [{ message: "NOT_ASSIGNED" }]);
      const receiptAssetId = await checkReceipt(tx, ctx, i);
      const paidAt = cairoTimeToUtc(i.paidAt, "12:00");
      const pay = await tx.contractorPayment.create({
        data: {
          projectId: i.projectId,
          contractorId: i.contractorId,
          amount: D(i.amount),
          method: i.method,
          paidAt,
          note: i.note,
          receiptAssetId,
          createdById: ctx.userId,
          clientMutationId: i.clientMutationId ?? null,
        },
        select: { id: true },
      });
      await tx.projectCostEntry.create({
        data: {
          projectId: i.projectId,
          source: "LABOR",
          sourceId: pay.id,
          amount: D(i.amount),
          occurredAt: paidAt,
          note: i.note,
        },
      });
      await audit(tx, {
        actorId: ctx.userId,
        action: "contractor.payment",
        entityType: "ContractorPayment",
        entityId: pay.id,
        after: i,
      });
      return { paymentId: pay.id, replay: false };
    })
    .catch(async (e: unknown) => {
      if ((e as { code?: string }).code === "P2002") {
        const again = await replay();
        if (again) return again;
      }
      throw e;
    });
}

export async function voidContractorPayment(ctx: Ctx, raw: { paymentId: string; reason: string; projectId?: string }) {
  assertCan(ctx, "contractor.pay");
  const i = voidPaymentInput.parse(raw);
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; projectId: string; voidedAt: Date | null }[]>`
      SELECT "id", "projectId", "voidedAt" FROM "ContractorPayment" WHERE "id" = ${i.paymentId} FOR UPDATE`;
    const p = rows[0];
    if (!p || (raw.projectId && p.projectId !== raw.projectId)) throw NotFound("الدفعة");
    if (p.voidedAt) throw Conflict("PAYMENT_VOIDED", "الدفعة دي اتلغت قبل كده");
    const now = new Date();
    await tx.contractorPayment.update({
      where: { id: p.id },
      data: { voidedAt: now, voidReason: i.reason, voidedById: ctx.userId },
    });
    const original = await tx.projectCostEntry.findFirst({
      where: { source: "LABOR", sourceId: p.id, reversesEntryId: null },
      select: { id: true, amount: true },
    });
    if (!original) throw Conflict("COST_ENTRY_MISSING", "قيد تكلفة الدفعة مش موجود");
    {
      await tx.projectCostEntry.create({
        data: {
          projectId: p.projectId,
          source: "LABOR",
          sourceId: p.id,
          amount: signedMoney(original.amount, -1),
          occurredAt: now,
          note: i.reason,
          reversesEntryId: original.id,
        },
      });
    }
    await audit(tx, {
      actorId: ctx.userId,
      action: "contractor.payment.void",
      entityType: "ContractorPayment",
      entityId: p.id,
      after: { reason: i.reason },
    });
    return { ok: true };
  });
}
