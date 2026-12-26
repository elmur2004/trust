/**
 * Clients and the sales pipeline (docs/modules/04-quotations-crm.md). Writes in one transaction with audit.
 * `advanceStageInTx` is the one entry point other modules (visits, quotations, estimates, projects) use to move a
 * client forward; it locks only the Client row (callers lock their own documents first: document → Client).
 */
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { assertCan, can, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, Forbidden, NotFound, Validation } from "@/lib/errors";
import { findPlace } from "@/lib/geocode";
import { isShortMapLink, parseMapLink, type MapPoint } from "@/lib/map-link";
import { nextNumber } from "@/lib/sequence";
import { workDateOf } from "@/lib/time";
import { randomUUID } from "node:crypto";
import { notifyUsers } from "@/modules/notifications/service";
import type { ClientInput, MoveStageInput, VisitInput } from "./schema";
import { canAutoAdvance, canManualMove, projectStageOf, type Stage } from "./stage";
import { visitNotes, visitWhen } from "./visit-text";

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
    data: { from: c.stage, to: e.to, entityType: e.entityType ?? null, entityId: e.entityId ?? null },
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

/** Sets the follow-up, or clears it when both are empty. */
export async function setNextAction(
  ctx: Ctx,
  input: { clientId: string; nextAction?: string | null; nextActionAt?: string | null },
) {
  assertCan(ctx, "client.manage");
  const text = input.nextAction ?? null;
  const at = input.nextActionAt ? new Date(input.nextActionAt) : null;
  if (at && !text) throw Validation("اكتب المتابعة", [{ message: "NEXT_ACTION_TEXT" }]);
  return db.$transaction(async (tx) => {
    await lockClient(tx, input.clientId);
    await tx.client.update({ where: { id: input.clientId }, data: { nextAction: text, nextActionAt: at } });
    await clientEvent(tx, {
      clientId: input.clientId,
      type: text ? "next_action" : "next_action_cleared",
      body: text,
      data: { at: at?.toISOString() ?? null },
      actorId: ctx.userId,
    });
    return { ok: true };
  });
}

/** The follow-up was done: it stays on the timeline and leaves the overdue list. */
export async function completeNextAction(ctx: Ctx, input: { clientId: string }) {
  assertCan(ctx, "client.manage");
  return db.$transaction(async (tx) => {
    await lockClient(tx, input.clientId);
    const c = await tx.client.findUniqueOrThrow({
      where: { id: input.clientId },
      select: { nextAction: true, nextActionAt: true },
    });
    if (!c.nextAction && !c.nextActionAt) throw Conflict("NO_NEXT_ACTION", "مفيش متابعة مستنية");
    await tx.client.update({ where: { id: input.clientId }, data: { nextAction: null, nextActionAt: null } });
    await clientEvent(tx, {
      clientId: input.clientId,
      type: "next_action_done",
      body: c.nextAction,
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
    const projects = await tx.project.findMany({ where: { clientId: c.id }, select: { status: true } });
    const check = canManualMove(c.stage, input.to, {
      lostReason: input.lostReasonCode,
      projectStage: projectStageOf(projects.map((p) => p.status)),
    });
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

/** undefined = leave the pin as it is, null = remove it. Short links are opened outside the transaction. */
async function readPlace(ctx: Ctx, place: string | null | undefined): Promise<MapPoint | null | undefined> {
  if (!place) return place as null | undefined;
  const direct = parseMapLink(place);
  if (direct) return direct;
  if (isShortMapLink(place)) return (await findPlace(ctx.userId, place)).point!;
  throw Validation("مش عارفين نقرا المكان: الصق لينك خرايط جوجل أو الإحداثيات", [
    { path: ["place"], message: "PLACE_UNREADABLE" },
  ]);
}

async function lockVisit(tx: Tx, visitId: string) {
  await tx.$queryRaw`SELECT "id" FROM "SiteVisit" WHERE "id" = ${visitId} FOR UPDATE`;
  return tx.siteVisit.findUnique({
    where: { id: visitId },
    include: { client: { select: { id: true, name: true } } },
  });
}

/** One notification about a visit, never to whoever did the thing. */
async function tellAboutVisit(
  tx: Tx,
  ctx: Ctx,
  userId: string | null,
  type: "visit.assigned" | "visit.changed" | "visit.unassigned" | "visit.cancelled",
  v: { id: string; clientId: string; clientName: string; scheduledAt: Date; address: string | null },
) {
  if (!userId || userId === ctx.userId) return;
  const title = {
    "visit.assigned": "زيارة موقع",
    "visit.changed": "معاد الزيارة اتغير",
    "visit.unassigned": "الزيارة دي مبقتش عليك",
    "visit.cancelled": "الزيارة اتلغت",
  }[type];
  const mine = type === "visit.assigned" || type === "visit.changed";
  await notifyUsers(tx, [userId], {
    type,
    title: `${title}: ${v.clientName}`,
    body: [visitWhen(v.scheduledAt), v.address].filter(Boolean).join(" · "),
    // office roles open the client's page, field roles their visit (notifications/links.ts)
    url: mine ? `/clients/${v.clientId}?visit=${v.id}` : "/visits",
  });
}

export async function scheduleVisit(ctx: Ctx, input: VisitInput) {
  assertCan(ctx, "client.manage");
  const place = await readPlace(ctx, input.place);
  const pin = place === undefined ? {} : { lat: place?.lat ?? null, lng: place?.lng ?? null };
  return db.$transaction(async (tx) => {
    const client = await tx.client.findUnique({
      where: { id: input.clientId },
      select: { id: true, name: true, address: true },
    });
    if (!client) throw NotFound("العميل");
    const scheduledAt = new Date(input.scheduledAt);
    const engineerId = input.engineerId ?? null;
    const address = input.address ?? client.address;
    const data = { clientId: client.id, scheduledAt, engineerId, address, isPaid: input.isPaid, ...pin };
    const about = (id: string) => ({ id, clientId: client.id, clientName: client.name, scheduledAt, address });

    if (input.id) {
      const v = await lockVisit(tx, input.id);
      if (!v || v.clientId !== client.id) throw NotFound("الزيارة");
      if (v.status !== "SCHEDULED") throw Conflict("VISIT_CLOSED", "الزيارة اتقفلت");
      // somebody who already goes stays on the visit even if their account has changed since
      if (engineerId && engineerId !== v.engineerId) await assertStaffUser(tx, engineerId);
      const notes = input.notes === undefined ? undefined : (input.notes ?? "");
      const moved =
        v.scheduledAt.getTime() !== scheduledAt.getTime() ||
        v.address !== address ||
        (place !== undefined &&
          (v.lat?.toFixed(7) !== (place?.lat ?? undefined) || v.lng?.toFixed(7) !== (place?.lng ?? undefined))) ||
        (notes !== undefined && notes !== ((await visitNotes(tx, client.id)).get(v.id) ?? ""));
      const reassigned = v.engineerId !== engineerId;
      if (!moved && !reassigned && v.isPaid === input.isPaid) return { visitId: v.id };
      await tx.siteVisit.update({ where: { id: v.id }, data });
      await audit(tx, {
        actorId: ctx.userId,
        action: "visit.update",
        entityType: "SiteVisit",
        entityId: v.id,
        before: { scheduledAt: v.scheduledAt, engineerId: v.engineerId, address: v.address, isPaid: v.isPaid },
        after: data,
      });
      const engineer = engineerId
        ? await tx.user.findUnique({ where: { id: engineerId }, select: { name: true } })
        : null;
      await clientEvent(tx, {
        clientId: client.id,
        type: "visit_changed",
        body: [visitWhen(scheduledAt), engineer?.name].filter(Boolean).join(" · "),
        data: { visitId: v.id, at: input.scheduledAt, ...(notes === undefined ? {} : { notes }) },
        actorId: ctx.userId,
      });
      if (reassigned) {
        await tellAboutVisit(tx, ctx, v.engineerId, "visit.unassigned", about(v.id));
        await tellAboutVisit(tx, ctx, engineerId, "visit.assigned", about(v.id));
      } else if (moved) await tellAboutVisit(tx, ctx, engineerId, "visit.changed", about(v.id));
      return { visitId: v.id };
    }

    if (engineerId) await assertStaffUser(tx, engineerId);
    const v = await tx.siteVisit.create({ data: { ...data, createdById: ctx.userId } });
    await audit(tx, {
      actorId: ctx.userId,
      action: "visit.schedule",
      entityType: "SiteVisit",
      entityId: v.id,
      after: data,
    });
    await clientEvent(tx, {
      clientId: client.id,
      type: "visit",
      body: input.isPaid ? "زيارة مدفوعة" : "زيارة مجانية",
      data: { visitId: v.id, at: input.scheduledAt, ...(input.notes ? { notes: input.notes } : {}) },
      actorId: ctx.userId,
    });
    await advanceStageInTx(tx, {
      clientId: client.id,
      to: "VISIT",
      event: "visit.scheduled",
      entityType: "SiteVisit",
      entityId: v.id,
      actorId: ctx.userId,
    });
    await tellAboutVisit(tx, ctx, engineerId, "visit.assigned", about(v.id));
    return { visitId: v.id };
  });
}

/**
 * Whoever manages clients, or the engineer or designer the visit is on (from the phone, possibly later: the same
 * outcome sent twice is one visit done).
 */
export async function completeVisit(ctx: Ctx, input: { visitId: string; outcome: string; clientMutationId?: string }) {
  const manages = can(ctx, "client.manage");
  if (!manages) assertCan(ctx, "visit.viewOwn", { list: true });
  return db.$transaction(async (tx) => {
    const v = await lockVisit(tx, input.visitId);
    // the same answer for a missing visit and for somebody else's
    if (!manages && (!v?.engineerId || !can(ctx, "visit.viewOwn", { ownerUserId: v.engineerId }))) throw Forbidden();
    if (!v) throw NotFound("الزيارة");
    if (v.status === "DONE" && v.outcome === input.outcome) return { ok: true, replay: true };
    if (v.status !== "SCHEDULED") throw Conflict("VISIT_CLOSED", "الزيارة اتقفلت");
    await tx.siteVisit.update({
      where: { id: v.id },
      data: { status: "DONE", doneAt: new Date(), outcome: input.outcome },
    });
    await clientEvent(tx, {
      clientId: v.clientId,
      type: "visit_done",
      body: input.outcome,
      data: { visitId: v.id },
      actorId: ctx.userId,
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "visit.update",
      entityType: "SiteVisit",
      entityId: v.id,
      after: { status: "DONE", clientMutationId: input.clientMutationId ?? null },
    });
    return { ok: true, replay: false };
  });
}

export async function cancelVisit(ctx: Ctx, input: { visitId: string; reason: string }) {
  assertCan(ctx, "client.manage");
  return db.$transaction(async (tx) => {
    const v = await lockVisit(tx, input.visitId);
    if (!v) throw NotFound("الزيارة");
    if (v.status !== "SCHEDULED") throw Conflict("VISIT_CLOSED", "الزيارة اتقفلت");
    await tx.siteVisit.update({ where: { id: v.id }, data: { status: "CANCELLED", cancelReason: input.reason } });
    await clientEvent(tx, {
      clientId: v.clientId,
      type: "visit_cancelled",
      body: input.reason,
      data: { visitId: v.id },
      actorId: ctx.userId,
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "visit.update",
      entityType: "SiteVisit",
      entityId: v.id,
      after: { status: "CANCELLED", reason: input.reason },
    });
    await tellAboutVisit(tx, ctx, v.engineerId, "visit.cancelled", {
      id: v.id,
      clientId: v.clientId,
      clientName: v.client.name,
      scheduledAt: v.scheduledAt,
      address: v.address,
    });
    return { ok: true };
  });
}
