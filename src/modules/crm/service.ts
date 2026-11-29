/**
 * Clients and the sales pipeline (docs/modules/04-quotations-crm.md). Writes in one transaction with audit.
 * `advanceStageInTx` is the one entry point other modules (visits, quotations, estimates, projects) use to move a
 * client forward; it locks only the Client row (callers lock their own documents first: document → Client).
 */
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, NotFound, Validation } from "@/lib/errors";
import { nextNumber } from "@/lib/sequence";
import { workDateOf } from "@/lib/time";
import { randomUUID } from "node:crypto";
import { notifyUsers } from "@/modules/notifications/service";
import type { ClientInput, MoveStageInput, VisitInput } from "./schema";
import { canAutoAdvance, canManualMove, type Stage } from "./stage";

/** Visit engineers and client owners are active office/field staff (never a client or another portal user). */
async function assertStaffUser(tx: Tx, userId: string) {
  const u = await tx.user.findUnique({ where: { id: userId }, select: { banned: true, role: true } });
  if (!u || u.banned || !["OWNER", "MANAGER", "SITE_ENGINEER", "DESIGNER"].includes(u.role))
    throw Validation("الشخص ده مش من فريق المكتب أو موقوف", [{ message: "INACTIVE_REFERENCE" }]);
}

/** Timeline entry (ClientActivity). */
export async function clientEvent(
  tx: Tx,
  e: { clientId: string; type: string; body?: string | null; data?: Prisma.InputJsonValue; actorId?: string | null },
) {
  await tx.clientActivity.create({
    data: { clientId: e.clientId, type: e.type, body: e.body ?? null, data: e.data, actorId: e.actorId ?? null },
  });
}

async function lockClient(tx: Tx, clientId: string) {
  const rows = await tx.$queryRaw<{ id: string; stage: Stage; ownerUserId: string | null; updatedAt: Date }[]>`
    SELECT "id", "stage"::text AS "stage", "ownerUserId", "updatedAt" FROM "Client" WHERE "id" = ${clientId} FOR NO KEY UPDATE`;
  if (!rows[0]) throw NotFound("العميل");
  return rows[0];
}

/**
 * Event-driven move: forward only, never out of LOST (an event on a LOST client is only logged).
 * Returns whether the stage changed.
 */
export async function advanceStageInTx(
  tx: Tx,
  e: { clientId: string; to: Stage; event: string; entityType?: string; entityId?: string; actorId?: string | null },
): Promise<{ changed: boolean }> {
  const c = await lockClient(tx, e.clientId);
  if (!canAutoAdvance(c.stage, e.to)) {
    if (c.stage === "LOST")
      await clientEvent(tx, {
        clientId: c.id,
        type: "event_on_lost",
        body: e.event,
        data: { to: e.to },
        actorId: e.actorId,
      });
    return { changed: false };
  }
  await tx.client.update({ where: { id: c.id }, data: { stage: e.to, stageChangedAt: new Date() } });
  await tx.clientStageChange.create({
    data: {
      clientId: c.id,
      fromStage: c.stage,
      toStage: e.to,
      actorId: e.actorId ?? null,
      source: "AUTO",
      event: e.event,
      entityType: e.entityType ?? null,
      entityId: e.entityId ?? null,
    },
  });
  await clientEvent(tx, {
    clientId: c.id,
    type: "stage_change",
    body: e.event,
    data: { from: c.stage, to: e.to },
    actorId: e.actorId,
  });
  return { changed: true };
}

export async function createClient(ctx: Ctx, input: ClientInput) {
  assertCan(ctx, "client.manage");
  return db.$transaction(async (tx) => {
    if (input.ownerUserId) await assertStaffUser(tx, input.ownerUserId);
    const dup = await tx.client.findFirst({
      where: { OR: [{ phone: input.phone }, { phone2: input.phone }] },
      select: { id: true, code: true, name: true },
    });
    const c = await tx.client.create({
      data: {
        code: `TMP-${randomUUID()}`,
        name: input.name,
        phone: input.phone,
        phone2: input.phone2 ?? null,
        email: input.email ?? null,
        regionId: input.regionId ?? null,
        address: input.address ?? null,
        source: input.source ?? null,
        ownerUserId: input.ownerUserId ?? null,
        notes: input.notes ?? null,
        createdById: ctx.userId,
      },
    });
    await tx.clientStageChange.create({
      data: { clientId: c.id, toStage: "LEAD", actorId: ctx.userId, source: "MANUAL", event: "client.created" },
    });
    await clientEvent(tx, { clientId: c.id, type: "created", actorId: ctx.userId });
    await audit(tx, {
      actorId: ctx.userId,
      action: "client.create",
      entityType: "Client",
      entityId: c.id,
      after: input,
    });
    const year = workDateOf(new Date()).slice(0, 4);
    const code = await nextNumber(tx, `CLIENT-${year}`, `CL-${year}-`);
    await tx.client.update({ where: { id: c.id }, data: { code } });
    return { clientId: c.id, code, duplicatePhoneOf: dup };
  });
}

export async function updateClient(ctx: Ctx, input: ClientInput & { id: string }) {
  assertCan(ctx, "client.manage");
  return db.$transaction(async (tx) => {
    const before = await tx.client.findUnique({ where: { id: input.id } });
    if (!before) throw NotFound("العميل");
    if (input.ownerUserId && input.ownerUserId !== before.ownerUserId) await assertStaffUser(tx, input.ownerUserId);
    const after = await tx.client.update({
      where: { id: input.id },
      data: {
        name: input.name,
        phone: input.phone,
        phone2: input.phone2 ?? null,
        email: input.email ?? null,
        regionId: input.regionId ?? null,
        address: input.address ?? null,
        source: input.source ?? null,
        ownerUserId: input.ownerUserId ?? null,
        notes: input.notes ?? null,
      },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "client.update",
      entityType: "Client",
      entityId: input.id,
      before,
      after,
    });
    return { clientId: after.id };
  });
}

export async function setNextAction(
  ctx: Ctx,
  input: { clientId: string; nextAction?: string | null; nextActionAt?: string | null },
) {
  assertCan(ctx, "client.manage");
  return db.$transaction(async (tx) => {
    await lockClient(tx, input.clientId);
    await tx.client.update({
      where: { id: input.clientId },
      data: {
        nextAction: input.nextAction ?? null,
        nextActionAt: input.nextActionAt ? new Date(input.nextActionAt) : null,
      },
    });
    await clientEvent(tx, {
      clientId: input.clientId,
      type: "next_action",
      body: input.nextAction ?? null,
      data: { at: input.nextActionAt ?? null },
      actorId: ctx.userId,
    });
    return { ok: true };
  });
}

export async function addActivity(ctx: Ctx, input: { clientId: string; type: string; body: string }) {
  assertCan(ctx, "client.manage");
  return db.$transaction(async (tx) => {
    const c = await tx.client.findUnique({ where: { id: input.clientId }, select: { id: true } });
    if (!c) throw NotFound("العميل");
    await clientEvent(tx, { clientId: c.id, type: input.type, body: input.body, actorId: ctx.userId });
    return { ok: true };
  });
}

/** Kanban drag / reopen. LOST needs a reason; EXECUTION/HANDOVER are project-driven. */
export async function moveStage(ctx: Ctx, input: MoveStageInput) {
  assertCan(ctx, "client.manage");
  return db.$transaction(async (tx) => {
    const c = await lockClient(tx, input.clientId);
    if (input.expectedUpdatedAt && new Date(input.expectedUpdatedAt).getTime() !== c.updatedAt.getTime())
      throw Conflict("STALE", "حد تاني حرّك العميل ده، حدّث الصفحة");
    const check = canManualMove(c.stage, input.to, { lostReason: input.lostReasonCode });
    if (!check.ok) {
      if (check.code === "LOST_REASON_REQUIRED") throw Validation("اختار سبب الخسارة", [{ message: check.code }]);
      throw Conflict(check.code, "النقلة دي مش مسموحة");
    }
    await tx.client.update({
      where: { id: c.id },
      data: {
        stage: input.to,
        stageChangedAt: new Date(),
        lostReasonCode: input.to === "LOST" ? input.lostReasonCode! : null,
        lostReason: input.to === "LOST" ? (input.note ?? null) : null,
      },
    });
    await tx.clientStageChange.create({
      data: {
        clientId: c.id,
        fromStage: c.stage,
        toStage: input.to,
        actorId: ctx.userId,
        source: "MANUAL",
        reason:
          input.to === "LOST" ? `${input.lostReasonCode}${input.note ? `: ${input.note}` : ""}` : (input.note ?? null),
      },
    });
    await clientEvent(tx, {
      clientId: c.id,
      type: "stage_change",
      body: input.note ?? null,
      data: { from: c.stage, to: input.to, lostReasonCode: input.lostReasonCode ?? null, manual: true },
      actorId: ctx.userId,
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "client.stage",
      entityType: "Client",
      entityId: c.id,
      before: { stage: c.stage },
      after: { stage: input.to, lostReasonCode: input.lostReasonCode ?? null, note: input.note ?? null },
    });
    return { stage: input.to };
  });
}

// ───────────── visits ─────────────

export async function scheduleVisit(ctx: Ctx, input: VisitInput) {
  assertCan(ctx, "client.manage");
  return db.$transaction(async (tx) => {
    const client = await tx.client.findUnique({
      where: { id: input.clientId },
      select: { id: true, name: true, address: true },
    });
    if (!client) throw NotFound("العميل");
    if (input.engineerId) await assertStaffUser(tx, input.engineerId);
    const data = {
      clientId: client.id,
      scheduledAt: new Date(input.scheduledAt),
      engineerId: input.engineerId ?? null,
      address: input.address ?? client.address,
      isPaid: input.isPaid,
    };
    let visitId: string;
    if (input.id) {
      const v = await tx.siteVisit.findUnique({ where: { id: input.id }, select: { status: true, clientId: true } });
      if (!v || v.clientId !== client.id) throw NotFound("الزيارة");
      if (v.status !== "SCHEDULED") throw Conflict("VISIT_CLOSED", "الزيارة اتقفلت");
      await tx.siteVisit.update({ where: { id: input.id }, data });
      visitId = input.id;
      await audit(tx, {
        actorId: ctx.userId,
        action: "visit.update",
        entityType: "SiteVisit",
        entityId: visitId,
        after: data,
      });
    } else {
      const v = await tx.siteVisit.create({ data: { ...data, createdById: ctx.userId } });
      visitId = v.id;
      await audit(tx, {
        actorId: ctx.userId,
        action: "visit.schedule",
        entityType: "SiteVisit",
        entityId: visitId,
        after: data,
      });
      await clientEvent(tx, {
        clientId: client.id,
        type: "visit",
        body: input.isPaid ? "زيارة مدفوعة" : "زيارة مجانية",
        data: { visitId, at: input.scheduledAt },
        actorId: ctx.userId,
      });
      await advanceStageInTx(tx, {
        clientId: client.id,
        to: "VISIT",
        event: "visit.scheduled",
        entityType: "SiteVisit",
        entityId: visitId,
        actorId: ctx.userId,
      });
    }
    if (input.engineerId)
      await notifyUsers(tx, [input.engineerId], {
        type: "visit.assigned",
        title: `زيارة موقع: ${client.name}`,
        body: new Date(input.scheduledAt).toISOString(),
        url: `/clients/${client.id}`,
      });
    return { visitId };
  });
}

export async function completeVisit(ctx: Ctx, input: { visitId: string; outcome: string }) {
  assertCan(ctx, "client.manage");
  return db.$transaction(async (tx) => {
    const v = await tx.siteVisit.findUnique({ where: { id: input.visitId }, select: { status: true, clientId: true } });
    if (!v) throw NotFound("الزيارة");
    if (v.status !== "SCHEDULED") throw Conflict("VISIT_CLOSED", "الزيارة اتقفلت");
    await tx.siteVisit.update({
      where: { id: input.visitId },
      data: { status: "DONE", doneAt: new Date(), outcome: input.outcome },
    });
    await clientEvent(tx, {
      clientId: v.clientId,
      type: "visit_done",
      body: input.outcome,
      data: { visitId: input.visitId },
      actorId: ctx.userId,
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "visit.update",
      entityType: "SiteVisit",
      entityId: input.visitId,
      after: { status: "DONE" },
    });
    return { ok: true };
  });
}

export async function cancelVisit(ctx: Ctx, input: { visitId: string; reason: string }) {
  assertCan(ctx, "client.manage");
  return db.$transaction(async (tx) => {
    const v = await tx.siteVisit.findUnique({ where: { id: input.visitId }, select: { status: true, clientId: true } });
    if (!v) throw NotFound("الزيارة");
    if (v.status !== "SCHEDULED") throw Conflict("VISIT_CLOSED", "الزيارة اتقفلت");
    await tx.siteVisit.update({
      where: { id: input.visitId },
      data: { status: "CANCELLED", cancelReason: input.reason },
    });
    await clientEvent(tx, {
      clientId: v.clientId,
      type: "visit_cancelled",
      body: input.reason,
      data: { visitId: input.visitId },
      actorId: ctx.userId,
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "visit.update",
      entityType: "SiteVisit",
      entityId: input.visitId,
      after: { status: "CANCELLED", reason: input.reason },
    });
    return { ok: true };
  });
}
