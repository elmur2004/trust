/**
 * Stock writes (docs/modules/05-projects-inventory.md, .claude/skills/stock-movement). The ONLY entry points that
 * write StockMovement / StockBalance. Lock order and primitives: ./core.ts. Idempotent by `clientMutationId`.
 */
import "server-only";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, Forbidden, NotFound, Validation } from "@/lib/errors";
import {
  formatQty,
  movementCost,
  overPlanQty,
  costAt,
  perEnteredUnit,
  qtyBalance,
  ZERO,
  D,
  type Decimal,
} from "@/lib/money";
import { asDbDate } from "@/lib/time";
import { requestApproval } from "@/modules/approvals/service";
import { notifyUsers } from "@/modules/notifications/service";
import {
  applyToBalance,
  assertProjectAcceptsMovement,
  costBasis,
  movementValue,
  lockBalance,
  lockIncoming,
  lockPlan,
  overCostOf,
  postCostOf,
  postPendingIncoming,
  rejectPendingInTx,
  reverseInTx,
  shareProject,
  siteStoreOf,
  STOCK_NOT_ENOUGH,
  toBase,
} from "./core";
import { isOutgoing, netReceived, type BaseType } from "./ledger";
import {
  confirmTransferInput,
  movementInput,
  purchaseRequestInput,
  rejectTransferInput,
  reverseInput,
  transferInput,
  type MovementInput,
  type PurchaseRequestInput,
  type TransferInput,
} from "./schema";

const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "P2002";

export interface MovementResult {
  movementId: string;
  status: "POSTED" | "PENDING_APPROVAL" | "REJECTED";
  replay: boolean;
  overQty: string | null;
}

async function replayOf(ctx: Ctx, clientMutationId: string | null | undefined): Promise<MovementResult | null> {
  if (!clientMutationId) return null;
  const m = await db.stockMovement.findUnique({
    where: { clientMutationId },
    select: { id: true, status: true, createdById: true, variance: { select: { overQty: true } } },
  });
  if (!m) return null;
  if (m.createdById !== ctx.userId) throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم قبل كده");
  return { movementId: m.id, status: m.status, replay: true, overQty: m.variance?.overQty.toFixed(3) ?? null };
}

async function assertActive(tx: Tx, refs: { supplierId?: string | null; contractorId?: string | null }) {
  if (refs.supplierId) {
    const s = await tx.supplier.findUnique({ where: { id: refs.supplierId }, select: { isActive: true } });
    if (!s?.isActive) throw Validation("المورد مؤرشف أو مش موجود", [{ message: "INACTIVE_REFERENCE" }]);
  }
  if (refs.contractorId) {
    const c = await tx.contractor.findUnique({ where: { id: refs.contractorId }, select: { isActive: true } });
    if (!c?.isActive) throw Validation("المقاول مؤرشف أو مش موجود", [{ message: "INACTIVE_REFERENCE" }]);
  }
}

/** Device time is evidence, not authority: refuse clocks in the future or replays older than a week. */
function assertCapturedAt(capturedAt: string | null | undefined) {
  if (!capturedAt) return;
  const t = new Date(capturedAt).getTime();
  const now = Date.now();
  if (t > now + 10 * 60_000 || t < now - 7 * 24 * 3600_000)
    throw Validation("وقت الجهاز مش مظبوط؛ اظبط الساعة وحاول تاني", [{ message: "DEVICE_TIME" }]);
}

function requiredFields(i: ReturnType<typeof movementInput.parse>) {
  const need = (ok: boolean, code: string, msg: string) => {
    if (!ok) throw Validation(msg, [{ message: code }]);
  };
  switch (i.type) {
    case "RECEIPT":
      need(!!i.supplierId || i.clientSupplied, "SUPPLIER_REQUIRED", "اختار المورد أو علّم إن العميل هو اللي ورّد");
      break;
    case "RETURN_TO_SUPPLIER":
      need(!!i.supplierId, "SUPPLIER_REQUIRED", "اختار المورد");
      need(!!i.reason, "REASON_REQUIRED", "اكتب سبب المرتجع");
      break;
    case "ISSUE":
    case "RETURN_FROM_WORKER":
      need(!!i.contractorId || !!i.reason, "RECIPIENT_REQUIRED", "اختار المقاول أو اكتب اسم الصنايعي");
      break;
    case "WRITE_OFF":
    case "ADJUST_IN":
    case "ADJUST_OUT":
      need(!!i.reason, "REASON_REQUIRED", "اكتب السبب");
      break;
  }
  if (i.clientSupplied && i.type !== "RECEIPT") throw Validation("توريد العميل للاستلام بس", [{ message: "INVALID" }]);
}

/**
 * Records one movement on a project's site store. Outgoing types never take on-hand below zero; a receipt over
 * the plan (or of a material not in the plan) is saved PENDING_APPROVAL with a VarianceRequest and an approval.
 */
export async function postMovement(ctx: Ctx, raw: MovementInput): Promise<MovementResult> {
  const i = movementInput.parse(raw);
  if (i.type === "ADJUST_IN" || i.type === "ADJUST_OUT") assertCan(ctx, "stock.adjust");
  else assertCan(ctx, "stock.move", { projectId: i.projectId });
  requiredFields(i);
  const replay = await replayOf(ctx, i.clientMutationId);
  if (replay) return replay;
  assertCapturedAt(i.capturedAt);
  try {
    return await db.$transaction((tx) => postInTx(tx, ctx, i));
  } catch (e) {
    if (isUniqueViolation(e) && i.clientMutationId) {
      const again = await replayOf(ctx, i.clientMutationId);
      if (again) return again;
    }
    throw e;
  }
}

async function postInTx(tx: Tx, ctx: Ctx, i: ReturnType<typeof movementInput.parse>): Promise<MovementResult> {
  const type = i.type as BaseType;
  const storeId = await siteStoreOf(tx, i.projectId);
  const { qtyBase, isActive } = await toBase(tx, i.materialId, i.qty, i.unitId);
  if (!isActive && type === "RECEIPT") throw Validation("الخامة مؤرشفة", [{ message: "INACTIVE_REFERENCE" }]);
  await assertActive(tx, { supplierId: i.supplierId, contractorId: i.contractorId });
  if (i.purchaseRequestId) {
    const pr = await tx.purchaseRequest.findUnique({
      where: { id: i.purchaseRequestId },
      select: { projectId: true, status: true },
    });
    if (!pr || pr.projectId !== i.projectId || pr.status !== "APPROVED")
      throw Validation("طلب الشراء مش متوافق عليه أو مش للموقع ده", [{ message: "INVALID_REFERENCE" }]);
  }

  // locks: balance → plan → project
  const bal = await lockBalance(tx, storeId, i.materialId);
  const plan = type === "RECEIPT" ? await lockPlan(tx, i.projectId, i.materialId) : null;
  const project = await shareProject(tx, i.projectId);
  assertProjectAcceptsMovement(project.status, type);

  if (isOutgoing(type) && bal.onHand.lt(qtyBase)) throw STOCK_NOT_ENOUGH(bal.onHand, qtyBase);

  // cost (2 dp, authoritative) and unit cost per entered unit (4 dp, informational). Receipts carry their own cost
  // (typed, client-supplied 0, or estimated from the plan); every other type moves value at the moving average.
  let ownCost: Decimal | null = null;
  let costNote: string | null = null;
  if (type === "RECEIPT") {
    if (i.clientSupplied) ownCost = ZERO;
    else if (i.unitCost) ownCost = movementCost(i.qty, i.unitCost);
    else if (plan?.plannedUnitCost) {
      ownCost = costAt(qtyBase, plan.plannedUnitCost);
      costNote = "تكلفة تقديرية من المقايسة";
    }
  }
  const basis =
    type === "RETURN_FROM_WORKER" || type === "ADJUST_IN" ? await costBasis(tx, storeId, i.materialId) : undefined;
  const totalCost = movementValue(type, qtyBase, bal, ownCost, basis);
  const unitCost =
    totalCost === null
      ? null
      : i.unitCost && type === "RECEIPT" && !i.clientSupplied
        ? D(i.unitCost)
        : perEnteredUnit(totalCost, i.qty);

  const over =
    type === "RECEIPT"
      ? overPlanQty({ netReceived: netReceived(bal), qtyBase, revisedQty: plan?.revisedQty ?? null })
      : ZERO;
  if (over.gt(0) && !i.varianceReason)
    throw Validation(`الكمية دي هتزيد عن المقايسة بـ ${formatQty(over)} — محتاج موافقة؛ اكتب السبب`, [
      { message: "OVER_PLAN_REASON", overQty: over.toFixed(3) },
    ]);

  const status = over.gt(0) ? "PENDING_APPROVAL" : "POSTED";
  const occurredAt = i.capturedAt ? new Date(i.capturedAt) : new Date();
  const postedAt = status === "POSTED" ? new Date() : null;
  const m = await tx.stockMovement.create({
    data: {
      storeId,
      materialId: i.materialId,
      type,
      status,
      qty: i.qty,
      unitId: i.unitId,
      qtyBase,
      unitCost,
      totalCost,
      supplierId: i.supplierId ?? null,
      clientSupplied: i.clientSupplied,
      contractorId: i.contractorId ?? null,
      purchaseRequestId: i.purchaseRequestId ?? null,
      reason: i.reason,
      clientMutationId: i.clientMutationId ?? null,
      occurredAt,
      postedAt,
      createdById: ctx.userId,
    },
    select: { id: true },
  });

  if (status === "POSTED") {
    await applyToBalance(tx, { storeId, materialId: i.materialId, type, qtyBase, totalCost }, bal);
    if (totalCost) await postCostOf(tx, { id: m.id, type, totalCost, occurredAt }, i.projectId);
  } else {
    const material = await tx.material.findUniqueOrThrow({ where: { id: i.materialId }, select: { nameAr: true } });
    const v = await tx.varianceRequest.create({
      data: {
        movementId: m.id,
        overQty: over,
        overCost: overCostOf(over, plan?.plannedUnitCost ?? null, { totalCost, qtyBase }),
        reason: i.varianceReason!,
      },
      select: { id: true, overCost: true },
    });
    await requestApproval(tx, ctx, {
      subjectType: "STOCK_VARIANCE",
      subjectId: v.id,
      projectId: i.projectId,
      summary: `زيادة عن المقايسة: ${material.nameAr} ${formatQty(over)} — ${project.code}`,
      data: {
        movementId: m.id,
        projectId: i.projectId,
        materialId: i.materialId,
        overQty: over.toFixed(3),
        overCost: v.overCost?.toFixed(2) ?? null,
        plannedQty: plan?.revisedQty.toFixed(3) ?? null,
      },
    });
  }
  await audit(tx, {
    actorId: ctx.userId,
    action: "stock.post",
    entityType: "StockMovement",
    entityId: m.id,
    after: {
      projectId: i.projectId,
      type,
      materialId: i.materialId,
      qty: i.qty,
      unitId: i.unitId,
      qtyBase,
      status,
      totalCost,
      costNote,
      overQty: over.gt(0) ? over : null,
      clientMutationId: i.clientMutationId ?? null,
    },
  });
  return { movementId: m.id, status, replay: false, overQty: over.gt(0) ? over.toFixed(3) : null };
}

/** Manager correction: a REVERSAL of a posted movement (never an edit or delete). */
export async function reverseMovement(ctx: Ctx, raw: { movementId: string; reason: string; projectId?: string }) {
  assertCan(ctx, "stock.adjust");
  const i = reverseInput.parse(raw);
  return db.$transaction(async (tx) => {
    if (raw.projectId) {
      const m = await tx.stockMovement.findUnique({
        where: { id: i.movementId },
        select: { store: { select: { projectId: true } } },
      });
      if (m?.store.projectId !== raw.projectId) throw NotFound("حركة المخزن");
    }
    // original first (the reversal trigger locks it FOR NO KEY UPDATE as well)
    await tx.$queryRaw`SELECT "id" FROM "StockMovement" WHERE "id" = ${i.movementId} FOR NO KEY UPDATE`;
    return reverseInTx(tx, ctx.userId, i.movementId, i.reason);
  });
}

// ───────────────────────── transfers ─────────────────────────

/** TRANSFER_OUT posts now (source on-hand drops); the TRANSFER_IN waits for the receiving site to confirm. */
export async function createTransfer(ctx: Ctx, raw: TransferInput) {
  assertCan(ctx, "stock.transfer");
  const i = transferInput.parse(raw);
  if (i.fromProjectId === i.toProjectId) throw Validation("اختار موقع تاني", [{ message: "SAME_STORE" }]);
  return db.$transaction(async (tx) => {
    const fromStore = await siteStoreOf(tx, i.fromProjectId);
    const toStore = await siteStoreOf(tx, i.toProjectId);
    const { qtyBase } = await toBase(tx, i.materialId, i.qty, i.unitId);
    const bal = await lockBalance(tx, fromStore, i.materialId);
    const from = await shareProject(tx, i.fromProjectId);
    const to = await shareProject(tx, i.toProjectId);
    assertProjectAcceptsMovement(from.status, "TRANSFER_OUT");
    assertProjectAcceptsMovement(to.status, "TRANSFER_IN");
    if (bal.onHand.lt(qtyBase)) throw STOCK_NOT_ENOUGH(bal.onHand, qtyBase);
    const totalCost = movementValue("TRANSFER_OUT", qtyBase, bal, null)!;
    const unitCost = perEnteredUnit(totalCost, i.qty);
    const now = new Date();
    const out = await tx.stockMovement.create({
      data: {
        storeId: fromStore,
        materialId: i.materialId,
        type: "TRANSFER_OUT",
        status: "POSTED",
        qty: i.qty,
        unitId: i.unitId,
        qtyBase,
        unitCost,
        totalCost,
        reason: i.reason,
        occurredAt: now,
        postedAt: now,
        createdById: ctx.userId,
      },
      select: { id: true },
    });
    await applyToBalance(
      tx,
      { storeId: fromStore, materialId: i.materialId, type: "TRANSFER_OUT", qtyBase, totalCost },
      bal,
    );
    await postCostOf(tx, { id: out.id, type: "TRANSFER_OUT", totalCost, occurredAt: now }, i.fromProjectId);
    const inn = await tx.stockMovement.create({
      data: {
        storeId: toStore,
        materialId: i.materialId,
        type: "TRANSFER_IN",
        status: "PENDING_APPROVAL",
        qty: i.qty,
        unitId: i.unitId,
        qtyBase,
        unitCost,
        totalCost,
        counterpartMovementId: out.id,
        reason: i.reason,
        occurredAt: now,
        createdById: ctx.userId,
      },
      select: { id: true },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "stock.transfer",
      entityType: "StockMovement",
      entityId: out.id,
      after: {
        from: i.fromProjectId,
        to: i.toProjectId,
        materialId: i.materialId,
        qty: i.qty,
        qtyBase,
        transferInId: inn.id,
      },
    });
    const engineers = await tx.projectMember.findMany({
      where: { projectId: i.toProjectId, role: { in: ["SITE_ENGINEER", "STOREKEEPER"] } },
      select: { userId: true },
    });
    await notifyUsers(
      tx,
      engineers.map((e) => e.userId),
      { type: "stock.transfer", title: `تحويل خامات جاي من ${from.code} — أكّد الاستلام`, url: "/field/store" },
    );
    return { transferOutId: out.id, transferInId: inn.id };
  });
}

async function incomingTransfer(tx: Tx, ctx: Ctx, movementId: string) {
  // authorize on an unlocked read first (no row locks, no existence probe for scoped roles)
  const head = await tx.stockMovement.findUnique({
    where: { id: movementId },
    select: { type: true, store: { select: { projectId: true } } },
  });
  const projectId = head?.type === "TRANSFER_IN" ? head.store.projectId : null;
  const field = ctx.role === "SITE_ENGINEER" || ctx.role === "STOREKEEPER";
  // the receiving site's engineer/storekeeper, or the staff who move stock between stores
  if (field) {
    if (!projectId) throw ctx.projectIds ? Forbidden() : NotFound("التحويل");
    assertCan(ctx, "stock.move", { projectId });
  } else {
    assertCan(ctx, "stock.transfer");
    if (!projectId) throw NotFound("التحويل");
  }
  const m = await lockIncoming(tx, movementId);
  if (m.status !== "PENDING_APPROVAL") throw Conflict("MOVEMENT_NOT_PENDING", "التحويل ده اتأكد أو اترفض قبل كده");
  const variance = await tx.varianceRequest.findUnique({ where: { movementId }, select: { id: true } });
  if (variance) throw Conflict("VARIANCE_PENDING", "الاستلام مستني موافقة المدير على الزيادة");
  return { m, projectId };
}

/** Receiving site confirms a transfer. Over the plan → it waits for a variance approval like a receipt. */
export async function confirmTransferIn(ctx: Ctx, raw: { movementId: string; varianceReason?: string | null }) {
  const i = confirmTransferInput.parse(raw);
  return db.$transaction(async (tx) => {
    const { m, projectId } = await incomingTransfer(tx, ctx, i.movementId);
    const bal = await lockBalance(tx, m.storeId, m.materialId);
    const plan = await lockPlan(tx, projectId, m.materialId);
    const project = await shareProject(tx, projectId);
    assertProjectAcceptsMovement(project.status, "TRANSFER_IN");
    const over = overPlanQty({
      netReceived: netReceived(bal),
      qtyBase: m.qtyBase,
      revisedQty: plan?.revisedQty ?? null,
    });
    if (over.gt(0)) {
      if (!i.varianceReason)
        throw Validation(`الكمية دي هتزيد عن المقايسة بـ ${formatQty(over)} — محتاج موافقة؛ اكتب السبب`, [
          { message: "OVER_PLAN_REASON", overQty: over.toFixed(3) },
        ]);
      const v = await tx.varianceRequest.create({
        data: {
          movementId: m.id,
          overQty: over,
          overCost: overCostOf(over, plan?.plannedUnitCost ?? null, { totalCost: m.totalCost, qtyBase: m.qtyBase }),
          reason: i.varianceReason,
        },
        select: { id: true, overCost: true },
      });
      const material = await tx.material.findUniqueOrThrow({ where: { id: m.materialId }, select: { nameAr: true } });
      await requestApproval(tx, ctx, {
        subjectType: "STOCK_VARIANCE",
        subjectId: v.id,
        projectId,
        summary: `زيادة عن المقايسة (تحويل): ${material.nameAr} ${formatQty(over)} — ${project.code}`,
        data: {
          movementId: m.id,
          projectId,
          materialId: m.materialId,
          overQty: over.toFixed(3),
          overCost: v.overCost?.toFixed(2) ?? null,
        },
      });
      await audit(tx, {
        actorId: ctx.userId,
        action: "stock.transfer.confirm",
        entityType: "StockMovement",
        entityId: m.id,
        after: { status: "PENDING_APPROVAL", overQty: over },
      });
      return { movementId: m.id, status: "PENDING_APPROVAL" as const, overQty: over.toFixed(3) };
    }
    // within plan: post now (the rows are locked in ledger order already)
    const postedAt = new Date();
    await tx.stockMovement.update({ where: { id: m.id }, data: { status: "POSTED", postedAt } });
    await applyToBalance(
      tx,
      { storeId: m.storeId, materialId: m.materialId, type: "TRANSFER_IN", qtyBase: m.qtyBase, totalCost: m.totalCost },
      bal,
    );
    await postCostOf(
      tx,
      { id: m.id, type: "TRANSFER_IN", totalCost: m.totalCost, occurredAt: m.occurredAt },
      projectId,
    );
    await audit(tx, {
      actorId: ctx.userId,
      action: "stock.transfer.confirm",
      entityType: "StockMovement",
      entityId: m.id,
      after: { status: "POSTED" },
    });
    return { movementId: m.id, status: "POSTED" as const, overQty: null };
  });
}

/** Receiving site refuses a transfer: the TRANSFER_IN is rejected and the TRANSFER_OUT reversed (goods go back). */
export async function rejectTransferIn(ctx: Ctx, raw: { movementId: string; reason: string }) {
  const i = rejectTransferInput.parse(raw);
  return db.$transaction(async (tx) => {
    const { m } = await incomingTransfer(tx, ctx, i.movementId);
    await rejectPendingInTx(tx, ctx.userId, m, i.reason);
    await audit(tx, {
      actorId: ctx.userId,
      action: "stock.transfer.reject",
      entityType: "StockMovement",
      entityId: m.id,
      after: { reason: i.reason },
    });
    return { movementId: m.id, status: "REJECTED" as const };
  });
}

// ───────────────────────── purchase requests ─────────────────────────

/**
 * Engineer/storekeeper asks for materials for a site (phase 4 Q7). Lines over the remaining plan are flagged and
 * need a reason; the manager approves in the inbox. Approval does not change the plan.
 */
async function purchaseReplay(ctx: Ctx, clientMutationId: string | null | undefined) {
  if (!clientMutationId) return null;
  const prev = await db.purchaseRequest.findUnique({
    where: { clientMutationId },
    select: { id: true, createdById: true, status: true },
  });
  if (!prev) return null;
  if (prev.createdById !== ctx.userId) throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم قبل كده");
  return { requestId: prev.id, status: prev.status, replay: true, overPlanLines: 0 };
}

export async function createPurchaseRequest(ctx: Ctx, raw: PurchaseRequestInput) {
  const i = purchaseRequestInput.parse(raw);
  assertCan(ctx, "purchase.request", { projectId: i.projectId });
  const replay = await purchaseReplay(ctx, i.clientMutationId);
  if (replay) return replay;
  try {
    return await createPurchaseRequestTx(ctx, i);
  } catch (e) {
    if (isUniqueViolation(e) && i.clientMutationId) {
      const again = await purchaseReplay(ctx, i.clientMutationId);
      if (again) return again;
    }
    throw e;
  }
}

function createPurchaseRequestTx(ctx: Ctx, i: ReturnType<typeof purchaseRequestInput.parse>) {
  return db.$transaction(async (tx) => {
    const project = await shareProject(tx, i.projectId);
    if (project.status === "CLOSED" || project.status === "HANDED_OVER")
      throw Conflict("PROJECT_CLOSED", "المشروع اتسلّم أو اتقفل");
    const storeId = await siteStoreOf(tx, i.projectId);
    const lines: { materialId: string; qty: string; unitId: string; overPlan: boolean; reason: string | null }[] = [];
    const names: string[] = [];
    for (const l of i.lines) {
      const { qtyBase, isActive } = await toBase(tx, l.materialId, l.qty, l.unitId);
      if (!isActive) throw Validation("الخامة مؤرشفة", [{ message: "INACTIVE_REFERENCE" }]);
      const plan = await tx.stockPlan.findUnique({
        where: { projectId_materialId: { projectId: i.projectId, materialId: l.materialId } },
        select: { revisedQty: true },
      });
      const bal = await tx.stockBalance.findUnique({
        where: { storeId_materialId: { storeId, materialId: l.materialId } },
        select: { receivedTotal: true, transferredInTotal: true, returnedToSupplierTotal: true },
      });
      const received = bal ? netReceived(bal) : ZERO;
      const over = overPlanQty({ netReceived: received, qtyBase, revisedQty: plan?.revisedQty ?? null });
      if (over.gt(0) && !l.reason)
        throw Validation(`الكمية أكتر من الباقي في المقايسة بـ ${formatQty(over)}؛ اكتب السبب`, [
          { message: "OVER_PLAN_REASON", materialId: l.materialId, overQty: over.toFixed(3) },
        ]);
      lines.push({
        materialId: l.materialId,
        qty: l.qty,
        unitId: l.unitId,
        overPlan: over.gt(0),
        reason: l.reason,
      });
      const mat = await tx.material.findUniqueOrThrow({ where: { id: l.materialId }, select: { nameAr: true } });
      names.push(mat.nameAr);
    }
    const pr = await tx.purchaseRequest.create({
      data: {
        projectId: i.projectId,
        neededBy: i.neededBy ? asDbDate(i.neededBy) : null,
        note: i.note,
        clientMutationId: i.clientMutationId ?? null,
        capturedAt: i.capturedAt ? new Date(i.capturedAt) : null,
        createdById: ctx.userId,
        lines: { create: lines },
      },
      select: { id: true },
    });
    const overCount = lines.filter((l) => l.overPlan).length;
    await requestApproval(tx, ctx, {
      subjectType: "PURCHASE_REQUEST",
      subjectId: pr.id,
      projectId: i.projectId,
      summary: `طلب شراء ${project.code}: ${names.slice(0, 3).join("، ")}${names.length > 3 ? " …" : ""}`,
      data: { projectId: i.projectId, lines: lines.length, overPlanLines: overCount },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "purchase.request",
      entityType: "PurchaseRequest",
      entityId: pr.id,
      after: { projectId: i.projectId, lines },
    });
    return { requestId: pr.id, status: "PENDING" as const, replay: false, overPlanLines: overCount };
  });
}

/** The requester withdraws a pending request. */
export async function cancelPurchaseRequest(ctx: Ctx, requestId: string) {
  return db.$transaction(async (tx) => {
    // same order as decide(): the open ApprovalRequest first, then the request
    await tx.$queryRaw`SELECT "id" FROM "ApprovalRequest"
      WHERE "subjectType" = 'PURCHASE_REQUEST' AND "subjectId" = ${requestId} AND "status" = 'PENDING' FOR UPDATE`;
    const rows = await tx.$queryRaw<{ projectId: string; status: string; createdById: string }[]>`
      SELECT "projectId", "status"::text AS "status", "createdById" FROM "PurchaseRequest" WHERE "id" = ${requestId} FOR UPDATE`;
    const pr = rows[0];
    if (!pr) throw NotFound("طلب الشراء");
    assertCan(ctx, "purchase.request", { projectId: pr.projectId });
    if (pr.createdById !== ctx.userId && !["OWNER", "MANAGER"].includes(ctx.role))
      throw Conflict("NOT_REQUESTER", "طلب الشراء ده مش بتاعك");
    if (pr.status !== "PENDING") throw Conflict("REQUEST_DECIDED", "الطلب ده اتقرر قبل كده");
    const { cancelOpen } = await import("@/modules/approvals/service");
    await cancelOpen(tx, ctx, "PURCHASE_REQUEST", requestId);
    await tx.purchaseRequest.update({
      where: { id: requestId },
      data: { status: "CANCELLED", decidedAt: new Date(), decidedById: ctx.userId },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "purchase.decision",
      entityType: "PurchaseRequest",
      entityId: requestId,
      after: { status: "CANCELLED" },
    });
    return { ok: true };
  });
}

/** Read-only pre-check for the field form: over-plan quantity and on-hand for an intended movement. */
export async function planCheck(
  ctx: Ctx,
  input: { projectId: string; materialId: string; qty: string; unitId: string },
) {
  assertCan(ctx, "stock.view", { projectId: input.projectId });
  const storeId = await siteStoreOf(db as unknown as Tx, input.projectId);
  const { qtyBase } = await toBase(db as unknown as Tx, input.materialId, input.qty, input.unitId);
  const [plan, bal] = await Promise.all([
    db.stockPlan.findUnique({
      where: { projectId_materialId: { projectId: input.projectId, materialId: input.materialId } },
      select: { revisedQty: true },
    }),
    db.stockBalance.findUnique({ where: { storeId_materialId: { storeId, materialId: input.materialId } } }),
  ]);
  const received = bal ? netReceived(bal) : ZERO;
  const over = overPlanQty({ netReceived: received, qtyBase, revisedQty: plan?.revisedQty ?? null });
  return {
    qtyBase: qtyBase.toFixed(3),
    onHand: (bal?.onHand ?? ZERO).toFixed(3),
    planned: plan?.revisedQty.toFixed(3) ?? null,
    remaining: plan ? qtyBalance([plan.revisedQty], [received]).toFixed(3) : null,
    overQty: over.gt(0) ? over.toFixed(3) : null,
  };
}

export { postPendingIncoming };
