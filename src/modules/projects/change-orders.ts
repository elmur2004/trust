/**
 * Change orders (أوامر التغيير, phase 4 Q6). Manager drafts lines (catalog-priced with a BOM snapshot, an amended
 * accepted-estimate line, or a free line), submits → PENDING_CLIENT, staff record the client's decision.
 * APPROVED applies the BOM deltas to the stock plan as CHANGE_ORDER revisions (never below zero).
 * Writes: changeOrder.manage (O, M). Lock order: ChangeOrder → StockPlan rows (sorted by materialId) →
 * `nextNumber` last. DB triggers freeze lines outside DRAFT and decided orders.
 */
import "server-only";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, Forbidden, NotFound, Validation } from "@/lib/errors";
import {
  bomDelta,
  changeOrderTotals,
  clampQtyAtZero,
  D,
  lineUnitPrice,
  qtyBalance,
  ZERO,
  type Decimal,
} from "@/lib/money";
import { nextNumber } from "@/lib/sequence";
import { todayCairo } from "@/lib/time";
import { itemText } from "@/modules/catalog/item-text";
import { resolveItemCost } from "@/modules/catalog/resolve";
import { addPlanRevision, createPlanRow } from "@/modules/inventory/core";
import { postCardInTx } from "@/modules/chat/service";
import { notifyRoles, notifyUsers } from "@/modules/notifications/service";
import { activeLock } from "@/modules/portal/lock";
import { getSetting } from "@/modules/settings/service";
import {
  changeOrderDecisionInput,
  changeOrderHeaderInput,
  changeOrderLineInput,
  createChangeOrderInput,
  updateChangeOrderLineInput,
  type ChangeOrderLineInput,
} from "./schema";
import { isEnded } from "./status";

interface Component {
  materialId: string;
  qtyPerUnit: string;
  wastePct: string;
  unitPrice: string;
}

async function lockCo(tx: Tx, id: string, expectProjectId?: string) {
  const rows = await tx.$queryRaw<{ id: string; status: string; projectId: string; supervisionPct: string }[]>`
    SELECT "id", "status"::text AS "status", "projectId", "supervisionPct"::text AS "supervisionPct"
    FROM "ChangeOrder" WHERE "id" = ${id} FOR UPDATE`;
  // a caller that names the project (actions) must name the order's own project
  if (!rows[0] || (expectProjectId && rows[0].projectId !== expectProjectId)) throw NotFound("أمر التغيير");
  return rows[0];
}

const draftOnly = (status: string) => {
  if (status !== "DRAFT") throw Conflict("CHANGE_ORDER_NOT_DRAFT", "أمر التغيير اتبعت للعميل؛ اسحبه الأول عشان تعدّل");
};

/** The client hears that an order waits (unless their portal is locked); the card sits in their chat either way. */
async function tellClient(tx: Tx, actorId: string, co: { id: string; projectId: string }) {
  const { number, project } = await tx.changeOrder.findUniqueOrThrow({
    where: { id: co.id },
    select: { number: true, project: { select: { client: { select: { portalUserId: true } } } } },
  });
  await postCardInTx(tx, co.projectId, "CLIENT", actorId, { type: "change_order", code: number });
  const userId = project.client.portalUserId;
  if (userId && !(await activeLock(co.projectId, new Date(), tx)))
    await notifyUsers(tx, [userId], {
      type: "changeOrder.submitted",
      title: `تعديل ${number} على المقايسة مستني موافقتك`,
      url: `/projects/${co.projectId}/change-orders`,
      data: { changeOrderId: co.id },
    });
}

/**
 * The office hears the outcome. A decision goes to owner and manager; a refused or withdrawn order also to whoever
 * wrote it. Nobody is told about their own action.
 */
async function tellOffice(
  tx: Tx,
  actorId: string,
  co: { id: string; projectId: string },
  what: "APPROVED" | "REJECTED" | "WITHDRAWN",
) {
  const { number, createdById } = await tx.changeOrder.findUniqueOrThrow({
    where: { id: co.id },
    select: { number: true, createdById: true },
  });
  const n = {
    type: what === "WITHDRAWN" ? "changeOrder.withdrawn" : "changeOrder.decided",
    title:
      what === "APPROVED"
        ? `العميل وافق على أمر التغيير ${number}`
        : what === "REJECTED"
          ? `العميل رفض أمر التغيير ${number}`
          : `أمر التغيير ${number} اتسحب للتعديل`,
    url: `/projects/${co.projectId}/change-orders/${co.id}`,
    data: { changeOrderId: co.id },
  };
  if (what !== "WITHDRAWN") await notifyRoles(tx, ["OWNER", "MANAGER"], n, { exceptUserId: actorId });
  if (what === "APPROVED" || !createdById || createdById === actorId) return;
  const creator = await tx.user.findFirst({
    where: {
      id: createdById,
      banned: false,
      // owner and manager were told just now
      ...(what === "REJECTED" ? { role: { notIn: ["OWNER", "MANAGER"] } } : {}),
    },
    select: { id: true },
  });
  if (creator) await notifyUsers(tx, [creator.id], n);
}

async function recompute(tx: Tx, coId: string, supervisionPct: string, patch: Record<string, unknown> = {}) {
  const lines = await tx.changeOrderLine.findMany({
    where: { changeOrderId: coId },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    select: { id: true, qtyDelta: true, unitPrice: true, lineTotal: true },
  });
  const t = changeOrderTotals(lines, supervisionPct);
  for (const [k, l] of lines.entries()) {
    if (!l.lineTotal.eq(t.lineTotals[k]!))
      await tx.changeOrderLine.update({ where: { id: l.id }, data: { lineTotal: t.lineTotals[k]! } });
  }
  await tx.changeOrder.update({
    where: { id: coId },
    data: { ...patch, supervisionPct, subtotal: t.subtotal, total: t.total, editRevision: { increment: 1 } },
  });
  return t;
}

export async function createChangeOrder(ctx: Ctx, raw: { projectId: string; title: string; reason?: string | null }) {
  assertCan(ctx, "changeOrder.manage");
  const i = createChangeOrderInput.parse(raw);
  return db.$transaction(async (tx) => {
    const p = await tx.project.findUnique({
      where: { id: i.projectId },
      select: { id: true, code: true, status: true, acceptedVersion: { select: { supervisionPct: true } } },
    });
    if (!p) throw NotFound("المشروع");
    if (isEnded(p.status) || p.status === "HANDED_OVER")
      throw Conflict("PROJECT_CLOSED", "المشروع اتسلّم أو اتقفل؛ مفيش أوامر تغيير جديدة");
    const pct =
      p.acceptedVersion?.supervisionPct.toFixed(3) ?? String(await getSetting(tx, "estimate.defaultSupervisionPct"));
    const co = await tx.changeOrder.create({
      data: {
        projectId: p.id,
        number: `PENDING-${crypto.randomUUID()}`,
        title: i.title,
        reason: i.reason,
        supervisionPct: pct,
        createdById: ctx.userId,
      },
      select: { id: true },
    });
    const number = await nextNumber(tx, `CO-${p.id}`, `${p.code}-CO-`, 2);
    await tx.changeOrder.update({ where: { id: co.id }, data: { number } });
    await audit(tx, {
      actorId: ctx.userId,
      action: "changeOrder.create",
      entityType: "ChangeOrder",
      entityId: co.id,
      after: { projectId: p.id, number, title: i.title },
    });
    return { changeOrderId: co.id, number };
  });
}

export async function updateChangeOrderHeader(
  ctx: Ctx,
  raw: { changeOrderId: string; title: string; reason?: string | null; supervisionPct: string; projectId?: string },
) {
  assertCan(ctx, "changeOrder.manage");
  const i = changeOrderHeaderInput.parse(raw);
  return db.$transaction(async (tx) => {
    const co = await lockCo(tx, i.changeOrderId, raw.projectId);
    draftOnly(co.status);
    await recompute(tx, co.id, i.supervisionPct, { title: i.title, reason: i.reason });
    return { changeOrderId: co.id };
  });
}

/** Priced line: catalog item (today's prices, project region), an accepted-estimate line, or free text. */
async function pricedLine(tx: Tx, projectId: string, i: ReturnType<typeof changeOrderLineInput.parse>) {
  const qtyDelta = D(i.qtyDelta);
  if (qtyDelta.isZero()) throw Validation("الكمية لازم تكون أكبر أو أقل من صفر", [{ message: "QTY_NON_ZERO" }]);
  if (i.estimateLineId) {
    const line = await tx.estimateLine.findUnique({
      where: { id: i.estimateLineId },
      select: {
        versionId: true,
        descriptionSnapshotAr: true,
        unitSnapshot: true,
        qty: true,
        computedUnitPrice: true,
        overrideUnitPrice: true,
        clientSuppliedMaterials: true,
        catalogItemId: true,
        components: { select: { materialId: true, qtyPerUnit: true, wastePct: true, unitPriceSnapshot: true } },
      },
    });
    const p = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { acceptedVersionId: true } });
    if (!line || line.versionId !== p.acceptedVersionId)
      throw Validation("البند مش من مقايسة المشروع المعتمدة", [{ message: "INVALID_REFERENCE" }]);
    const unitPrice = i.unitPrice ? D(i.unitPrice) : (line.overrideUnitPrice ?? line.computedUnitPrice);
    return {
      estimateLineId: i.estimateLineId,
      catalogItemId: line.catalogItemId,
      descriptionAr: line.descriptionSnapshotAr,
      unitSnapshot: line.unitSnapshot,
      qtyDelta,
      unitPrice,
      // client-supplied materials stay in the plan (Q11), so their BOM moves the plan too, at price 0
      components: line.components.map((c): Component => ({
        materialId: c.materialId,
        qtyPerUnit: c.qtyPerUnit.toFixed(6),
        wastePct: c.wastePct.toFixed(3),
        unitPrice: line.clientSuppliedMaterials ? "0.0000" : c.unitPriceSnapshot.toFixed(4),
      })),
    };
  }
  if (i.catalogItemId) {
    const item = await tx.catalogItem.findUnique({
      where: { id: i.catalogItemId },
      select: { nameAr: true, descriptionAr: true, isActive: true, unit: { select: { code: true } } },
    });
    if (!item) throw NotFound("البند");
    if (!item.isActive) throw Validation("البند ده مؤرشف", [{ message: "INACTIVE_REFERENCE" }]);
    const p = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { regionId: true } });
    const cost = await resolveItemCost(tx, i.catalogItemId, { regionId: p.regionId, at: todayCairo() });
    if (!cost) throw NotFound("البند");
    // same rule as an estimate (catalog rule 4): an item with a price missing is never added at 0 without anyone
    // noticing; a typed price is a decision
    if (cost.missingPrice && !i.unitPrice)
      throw Validation("البند ده ناقصه سعر في الكتالوج: اكتب السعر أو كمّل الأسعار الأول", [
        { path: ["unitPrice"], message: "MISSING_PRICES" },
      ]);
    const computed = lineUnitPrice({
      qty: qtyDelta.abs(),
      materialUnitCost: cost.materialUnitCost,
      laborUnitCost: cost.laborUnitCost,
    });
    return {
      estimateLineId: null,
      catalogItemId: i.catalogItemId,
      descriptionAr: i.descriptionAr ?? itemText(item),
      unitSnapshot: item.unit.code,
      qtyDelta,
      unitPrice: i.unitPrice ? D(i.unitPrice) : computed,
      components: cost.components
        .filter((c) => !c.isOptional)
        .map((c): Component => ({
          materialId: c.materialId,
          qtyPerUnit: c.qtyPerUnit.toFixed(6),
          wastePct: c.wastePct.toFixed(3),
          unitPrice: (c.unitPrice ?? ZERO).toFixed(4),
        })),
    };
  }
  return {
    estimateLineId: null,
    catalogItemId: null,
    descriptionAr: i.descriptionAr!,
    unitSnapshot: i.unitCode!,
    qtyDelta,
    unitPrice: D(i.unitPrice!),
    components: [] as Component[],
  };
}

/**
 * What is left of each estimate line this order touches, once the order is counted: the line's quantity, plus
 * everything approved orders already added or removed on it, plus this order's own lines. Below zero means the
 * order removes work that is not there (it was never in the estimate, or an earlier order already took it out),
 * so the client would be credited twice. The estimate lines are locked first: two orders decided at the same
 * moment are checked one after the other. The lock is NO KEY UPDATE: a change-order line just inserted by another
 * transaction holds a key-share lock on its estimate line (the foreign key), which a plain FOR UPDATE would wait
 * for, and two such transactions would wait for each other.
 */
async function assertRemovalsFit(tx: Tx, changeOrderId: string) {
  const own = await tx.changeOrderLine.findMany({
    where: { changeOrderId, estimateLineId: { not: null } },
    select: { estimateLineId: true, qtyDelta: true },
  });
  const lineIds = [...new Set(own.map((l) => l.estimateLineId!))].sort();
  if (lineIds.length === 0) return;
  await tx.$queryRaw`SELECT "id" FROM "EstimateLine" WHERE "id" = ANY(${lineIds}) ORDER BY "id" FOR NO KEY UPDATE`;
  const [lines, approved] = await Promise.all([
    tx.estimateLine.findMany({ where: { id: { in: lineIds } }, select: { id: true, qty: true } }),
    tx.changeOrderLine.findMany({
      where: {
        estimateLineId: { in: lineIds },
        changeOrderId: { not: changeOrderId },
        changeOrder: { status: "APPROVED" },
      },
      select: { estimateLineId: true, qtyDelta: true },
    }),
  ]);
  for (const line of lines) {
    const of = (rows: { estimateLineId: string | null; qtyDelta: Decimal }[]) =>
      rows.filter((r) => r.estimateLineId === line.id).map((r) => r.qtyDelta);
    const left = qtyBalance([line.qty, ...of(approved), ...of(own)], []);
    if (left.isNegative())
      throw Validation("مينفعش تشيل أكتر من اللي فاضل من كمية البند في المقايسة", [
        { path: ["qtyDelta"], message: "QTY_BELOW_ZERO", overBy: left.neg().toFixed(3) },
      ]);
  }
}

export async function addChangeOrderLine(ctx: Ctx, raw: ChangeOrderLineInput & { projectId?: string }) {
  assertCan(ctx, "changeOrder.manage");
  const i = changeOrderLineInput.parse(raw);
  return db.$transaction(async (tx) => {
    const co = await lockCo(tx, i.changeOrderId, raw.projectId);
    draftOnly(co.status);
    const l = await pricedLine(tx, co.projectId, i);
    const count = await tx.changeOrderLine.count({ where: { changeOrderId: co.id } });
    const row = await tx.changeOrderLine.create({
      data: {
        changeOrderId: co.id,
        estimateLineId: l.estimateLineId,
        catalogItemId: l.catalogItemId,
        descriptionAr: l.descriptionAr,
        unitSnapshot: l.unitSnapshot,
        qtyDelta: l.qtyDelta,
        unitPrice: l.unitPrice,
        lineTotal: ZERO,
        componentsSnapshot: l.components as unknown as object,
        sortOrder: count,
      },
      select: { id: true },
    });
    await assertRemovalsFit(tx, co.id);
    const t = await recompute(tx, co.id, co.supervisionPct);
    return { lineId: row.id, total: t.total.toFixed(2) };
  });
}

export async function updateChangeOrderLine(
  ctx: Ctx,
  raw: { lineId: string; qtyDelta: string; unitPrice?: string | null; changeOrderId?: string; projectId?: string },
) {
  assertCan(ctx, "changeOrder.manage");
  const i = updateChangeOrderLineInput.parse(raw);
  return db.$transaction(async (tx) => {
    const head = await tx.changeOrderLine.findUnique({ where: { id: i.lineId }, select: { changeOrderId: true } });
    if (!head || (raw.changeOrderId && head.changeOrderId !== raw.changeOrderId)) throw NotFound("البند");
    const co = await lockCo(tx, head.changeOrderId, raw.projectId);
    draftOnly(co.status);
    const qtyDelta = D(i.qtyDelta);
    if (qtyDelta.isZero()) throw Validation("الكمية لازم تكون أكبر أو أقل من صفر", [{ message: "QTY_NON_ZERO" }]);
    await tx.changeOrderLine.update({
      where: { id: i.lineId },
      data: { qtyDelta, ...(i.unitPrice ? { unitPrice: D(i.unitPrice) } : {}) },
    });
    await assertRemovalsFit(tx, co.id);
    const t = await recompute(tx, co.id, co.supervisionPct);
    return { total: t.total.toFixed(2) };
  });
}

export async function deleteChangeOrderLine(
  ctx: Ctx,
  lineId: string,
  scope: { changeOrderId?: string; projectId?: string } = {},
) {
  assertCan(ctx, "changeOrder.manage");
  return db.$transaction(async (tx) => {
    const head = await tx.changeOrderLine.findUnique({ where: { id: lineId }, select: { changeOrderId: true } });
    if (!head || (scope.changeOrderId && head.changeOrderId !== scope.changeOrderId)) throw NotFound("البند");
    const co = await lockCo(tx, head.changeOrderId, scope.projectId);
    draftOnly(co.status);
    await tx.changeOrderLine.delete({ where: { id: lineId } });
    const t = await recompute(tx, co.id, co.supervisionPct);
    return { total: t.total.toFixed(2) };
  });
}

export async function submitChangeOrder(ctx: Ctx, changeOrderId: string, projectId?: string) {
  assertCan(ctx, "changeOrder.manage");
  return db.$transaction(async (tx) => {
    const co = await lockCo(tx, changeOrderId, projectId);
    draftOnly(co.status);
    const n = await tx.changeOrderLine.count({ where: { changeOrderId } });
    if (n === 0) throw Validation("ضيف بند واحد على الأقل", [{ message: "CHANGE_ORDER_EMPTY" }]);
    // deleting a line can leave the others removing more than is there: the client never gets such an order
    await assertRemovalsFit(tx, co.id);
    await tx.changeOrder.update({ where: { id: co.id }, data: { status: "PENDING_CLIENT", submittedAt: new Date() } });
    await tellClient(tx, ctx.userId, co);
    await audit(tx, { actorId: ctx.userId, action: "changeOrder.submit", entityType: "ChangeOrder", entityId: co.id });
    return { status: "PENDING_CLIENT" as const };
  });
}

export async function withdrawChangeOrder(ctx: Ctx, changeOrderId: string, projectId?: string) {
  assertCan(ctx, "changeOrder.manage");
  return db.$transaction(async (tx) => {
    const co = await lockCo(tx, changeOrderId, projectId);
    if (co.status !== "PENDING_CLIENT") throw Conflict("CHANGE_ORDER_NOT_PENDING", "أمر التغيير مش مستني رد العميل");
    await tx.changeOrder.update({ where: { id: co.id }, data: { status: "DRAFT", submittedAt: null } });
    await tellOffice(tx, ctx.userId, co, "WITHDRAWN");
    await audit(tx, {
      actorId: ctx.userId,
      action: "changeOrder.withdraw",
      entityType: "ChangeOrder",
      entityId: co.id,
    });
    return { status: "DRAFT" as const };
  });
}

export async function cancelChangeOrder(ctx: Ctx, changeOrderId: string, projectId?: string) {
  assertCan(ctx, "changeOrder.manage");
  return db.$transaction(async (tx) => {
    const co = await lockCo(tx, changeOrderId, projectId);
    if (co.status !== "DRAFT" && co.status !== "PENDING_CLIENT")
      throw Conflict("CHANGE_ORDER_DECIDED", "أمر التغيير اتقرر قبل كده");
    await tx.changeOrder.update({ where: { id: co.id }, data: { status: "CANCELLED" } });
    await audit(tx, { actorId: ctx.userId, action: "changeOrder.cancel", entityType: "ChangeOrder", entityId: co.id });
    return { status: "CANCELLED" as const };
  });
}

/** Material deltas of an order (pure over its lines' BOM snapshots). */
export function changeOrderPlanDelta(lines: { qtyDelta: Decimal; componentsSnapshot: unknown }[]) {
  return bomDelta(
    lines.map((l) => ({
      qtyDelta: l.qtyDelta,
      components: ((l.componentsSnapshot ?? []) as Component[]).map((c) => ({
        materialId: c.materialId,
        qtyPerUnit: c.qtyPerUnit,
        wastePct: c.wastePct,
      })),
    })),
  );
}

/**
 * Staff record the client's decision (portal decision arrives in phase 7). APPROVED → the plan moves by the BOM
 * deltas (CHANGE_ORDER revisions; a removal never takes a plan row below zero).
 */
export async function recordChangeOrderDecision(
  ctx: Ctx,
  raw: { changeOrderId: string; decision: "APPROVED" | "REJECTED"; rejectReason?: string | null; projectId?: string },
) {
  // phase 7 Q13: the client decides in the portal (own project, portal open); staff record decisions otherwise
  const portal = ctx.role === "CLIENT";
  if (portal) {
    if (!raw.projectId) throw Forbidden();
    assertCan(ctx, "changeOrder.clientDecide", { projectId: raw.projectId });
    const p = await db.project.findUnique({ where: { id: raw.projectId }, select: { clientId: true } });
    if (!p || p.clientId !== ctx.clientId) throw Forbidden();
    const { assertPortalOpen } = await import("@/modules/portal/lock");
    await assertPortalOpen(raw.projectId);
  } else assertCan(ctx, "changeOrder.manage");
  const i = changeOrderDecisionInput.parse(raw);
  return db.$transaction(async (tx) => {
    const co = await lockCo(tx, i.changeOrderId, raw.projectId);
    if (co.status !== "PENDING_CLIENT") throw Conflict("CHANGE_ORDER_NOT_PENDING", "أمر التغيير مش مستني رد العميل");
    const now = new Date();
    const applied: { materialId: string; delta: string }[] = [];
    if (i.decision === "APPROVED") {
      // an order written before another one was approved may now remove work that is already gone
      await assertRemovalsFit(tx, co.id);
      const lines = await tx.changeOrderLine.findMany({
        where: { changeOrderId: co.id },
        select: { qtyDelta: true, componentsSnapshot: true },
      });
      const delta = changeOrderPlanDelta(lines);
      const prices = new Map<string, string>();
      for (const l of lines)
        for (const c of (l.componentsSnapshot ?? []) as unknown as Component[])
          if (!prices.has(c.materialId)) prices.set(c.materialId, c.unitPrice);
      const materialIds = [...delta.keys()].sort();
      const rows =
        materialIds.length === 0
          ? []
          : await tx.$queryRaw<{ id: string; materialId: string; revisedQty: string }[]>`
              SELECT "id", "materialId", "revisedQty"::text AS "revisedQty" FROM "StockPlan"
              WHERE "projectId" = ${co.projectId} AND "materialId" = ANY(${materialIds}) ORDER BY "materialId" FOR UPDATE`;
      const byMaterial = new Map(rows.map((r) => [r.materialId, r]));
      for (const materialId of materialIds) {
        const d = delta.get(materialId)!;
        if (d.isZero()) continue;
        const row = byMaterial.get(materialId);
        if (!row && d.isNegative()) continue; // nothing planned to remove
        const planId =
          row?.id ??
          (await createPlanRow(
            tx,
            co.projectId,
            materialId,
            prices.has(materialId) ? D(prices.get(materialId)!) : null,
          ));
        const current = row ? D(row.revisedQty) : ZERO;
        // never below zero: the applied delta is what is left after clamping
        const target = clampQtyAtZero(qtyBalance([current, d], []));
        const appliedDelta = qtyBalance([target], [current]);
        await addPlanRevision(tx, {
          planId,
          source: "CHANGE_ORDER",
          sourceId: co.id,
          delta: appliedDelta,
          actorId: ctx.userId,
        });
        if (!appliedDelta.isZero()) {
          await tx.stockPlan.update({ where: { id: planId }, data: { changeOrderId: co.id } });
          applied.push({ materialId, delta: appliedDelta.toFixed(3) });
        }
      }
    }
    await tx.changeOrder.update({
      where: { id: co.id },
      data: {
        status: i.decision,
        clientDecisionAt: now,
        clientDecisionChannel: portal ? "PORTAL" : "STAFF_RECORDED",
        clientDecidedById: ctx.userId,
        ...(i.decision === "APPROVED" ? { approvedAt: now } : { rejectReason: i.rejectReason }),
      },
    });
    await tellOffice(tx, ctx.userId, co, i.decision);
    await audit(tx, {
      actorId: ctx.userId,
      action: portal ? "changeOrder.clientDecision" : "changeOrder.decision",
      entityType: "ChangeOrder",
      entityId: co.id,
      after: { decision: i.decision, rejectReason: i.rejectReason, planDeltas: applied },
    });
    return { status: i.decision, planDeltas: applied };
  });
}

export async function deleteDraftChangeOrder(ctx: Ctx, changeOrderId: string, projectId?: string) {
  assertCan(ctx, "changeOrder.manage");
  return db.$transaction(async (tx) => {
    const co = await lockCo(tx, changeOrderId, projectId);
    draftOnly(co.status);
    await tx.changeOrder.delete({ where: { id: co.id } });
    await audit(tx, {
      actorId: ctx.userId,
      action: "changeOrder.cancel",
      entityType: "ChangeOrder",
      entityId: co.id,
      after: { deleted: true },
    });
    return { ok: true };
  });
}
