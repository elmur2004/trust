/**
 * Services price list and quotations (docs/modules/04-quotations-crm.md, decisions in docs/plans/phase-3.md).
 * Lock order: Quotation → its lines → Invoice → Client; `nextNumber` last. DB triggers freeze sent quotations.
 */
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, Locked, NotFound, Validation } from "@/lib/errors";
import type { Prisma } from "@/generated/prisma/client";
import { D, quotationTotals, round4, type Decimal, type DecimalLike } from "@/lib/money";
import { nextNumber } from "@/lib/sequence";
import { addDays, asDbDate, dateOnly, todayCairo, workDateOf } from "@/lib/time";
import { advanceStageInTx, clientEvent } from "@/modules/crm/service";
import { createInvoiceFromQuotationInTx } from "@/modules/finance/service";
import { notifyRoles } from "@/modules/notifications/service";
import { getSettings } from "@/modules/settings/service";
import type { QuotationHeaderInput, QuotationLineInput, ServiceInput } from "./schema";

// ───────────── services price list ─────────────

export async function saveService(ctx: Ctx, input: ServiceInput) {
  assertCan(ctx, "service.manage");
  return db.$transaction(async (tx) => {
    const data = {
      code: input.code ?? null,
      nameAr: input.nameAr,
      nameEn: input.nameEn ?? null,
      basis: input.basis,
      defaultPrice: D(input.defaultPrice),
      isFree: input.isFree,
      sortOrder: input.sortOrder,
    };
    const before = input.id ? await tx.service.findUnique({ where: { id: input.id } }) : null;
    if (input.id && !before) throw NotFound("الخدمة");
    const after = input.id
      ? await tx.service.update({ where: { id: input.id }, data })
      : await tx.service.create({ data });
    await audit(tx, {
      actorId: ctx.userId,
      action: "service.save",
      entityType: "Service",
      entityId: after.id,
      before,
      after,
    });
    return { id: after.id };
  });
}

export async function setServiceActive(ctx: Ctx, input: { id: string; active: boolean }) {
  assertCan(ctx, "service.manage");
  return db.$transaction(async (tx) => {
    await tx.service.update({ where: { id: input.id }, data: { isActive: input.active } });
    await audit(tx, {
      actorId: ctx.userId,
      action: "service.save",
      entityType: "Service",
      entityId: input.id,
      after: { active: input.active },
    });
    return { id: input.id };
  });
}

// ───────────── quotations ─────────────

type QRow = { id: string; status: string; clientId: string; editRevision: number; number: string };

async function lockQuotation(tx: Tx, id: string): Promise<QRow> {
  const rows = await tx.$queryRaw<QRow[]>`
    SELECT "id", "status"::text AS "status", "clientId", "editRevision", "number" FROM "Quotation" WHERE "id" = ${id} FOR UPDATE`;
  if (!rows[0]) throw NotFound("الكوتيشن");
  return rows[0];
}

async function draftQuotation(tx: Tx, id: string, expectedRevision?: number) {
  const q = await lockQuotation(tx, id);
  if (q.status !== "DRAFT")
    throw Locked(q.status === "CANCELLED" ? "المسودة دي اتلغت" : "الكوتيشن اتبعت ومينفعش يتعدّل؛ اعمل نسخة جديدة", {
      status: q.status,
    });
  if (expectedRevision !== undefined && expectedRevision !== q.editRevision)
    throw Conflict("STALE", "حد تاني عدّل الكوتيشن، حدّث الصفحة");
  return q;
}

async function quotationOfLine(tx: Tx, lineId: string) {
  const l = await tx.quotationLine.findUnique({ where: { id: lineId }, select: { quotationId: true } });
  if (!l) throw NotFound("البند");
  return l.quotationId;
}

/** Recomputes line totals, subtotal, total from the lines (money.ts) and bumps editRevision. */
async function recompute(
  tx: Tx,
  quotationId: string,
  patch: Prisma.QuotationUpdateInput & { discount?: Decimal } = {},
) {
  const q = await tx.quotation.findUniqueOrThrow({ where: { id: quotationId }, select: { discount: true } });
  const discount = patch.discount ?? q.discount;
  const lines = await tx.quotationLine.findMany({
    where: { quotationId },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
  });
  let t;
  try {
    t = quotationTotals(
      lines.map((l) => ({ qty: l.qty, unitPrice: l.unitPrice })),
      discount,
    );
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    throw Validation("الخصم أكبر من إجمالي الكوتيشن", [{ message: "DISCOUNT_TOO_LARGE" }]);
  }
  for (const [i, l] of lines.entries())
    if (!l.lineTotal.eq(t.lineTotals[i]!))
      await tx.quotationLine.update({ where: { id: l.id }, data: { lineTotal: t.lineTotals[i]! } });
  await tx.quotation.update({
    where: { id: quotationId },
    // discount and totals in ONE update (CHECK total = subtotal − discount)
    data: { ...patch, discount: t.discount, subtotal: t.subtotal, total: t.total, editRevision: { increment: 1 } },
  });
  return t;
}

async function serviceLine(tx: Tx, serviceId: string, qty: DecimalLike, unitPrice?: string) {
  const s = await tx.service.findUnique({ where: { id: serviceId } });
  if (!s || !s.isActive) throw Validation("الخدمة مؤرشفة أو مش موجودة", [{ message: "INACTIVE_REFERENCE" }]);
  const price = s.isFree ? D("0") : D(unitPrice ?? s.defaultPrice);
  return {
    serviceId: s.id,
    description: s.nameAr,
    basisSnapshot: s.basis,
    qty: D(qty),
    unitPrice: round4(price),
    lineTotal: D("0"),
  };
}

export async function createQuotation(
  ctx: Ctx,
  input: { clientId: string; fromVisitId?: string; serviceIds: string[] },
) {
  assertCan(ctx, "quotation.manage");
  return db.$transaction(async (tx) => {
    const client = await tx.client.findUnique({ where: { id: input.clientId }, select: { id: true } });
    if (!client) throw NotFound("العميل");
    const s = await getSettings(tx, ["quotation.validityDays", "quotation.defaultTerms"]);
    const q = await tx.quotation.create({
      data: {
        number: `TMP-${randomUUID()}`,
        clientId: client.id,
        validUntil: asDbDate(addDays(todayCairo(), s["quotation.validityDays"])),
        terms: s["quotation.defaultTerms"],
        createdById: ctx.userId,
      },
    });
    const serviceIds = [...input.serviceIds];
    if (input.fromVisitId) {
      // lock the visit: two parallel "make quotation" clicks must not both link it (double visit fee)
      await tx.$queryRaw`SELECT "id" FROM "SiteVisit" WHERE "id" = ${input.fromVisitId} FOR UPDATE`;
      const v = await tx.siteVisit.findUnique({
        where: { id: input.fromVisitId },
        select: { clientId: true, isPaid: true, quotationId: true, status: true },
      });
      if (!v || v.clientId !== client.id) throw NotFound("الزيارة");
      if (v.status === "CANCELLED") throw Conflict("VISIT_CLOSED", "الزيارة اتلغت");
      if (v.quotationId) throw Conflict("VISIT_HAS_QUOTATION", "الزيارة دي ليها كوتيشن بالفعل");
      await tx.siteVisit.update({ where: { id: input.fromVisitId }, data: { quotationId: q.id } });
      const visitService = await tx.service.findUnique({
        where: { code: "SITE_VISIT" },
        select: { id: true, isActive: true },
      });
      if (visitService?.isActive && v.isPaid && !serviceIds.includes(visitService.id))
        serviceIds.unshift(visitService.id);
    }
    for (const [i, sid] of serviceIds.entries())
      await tx.quotationLine.create({
        data: { ...(await serviceLine(tx, sid, "1")), quotationId: q.id, sortOrder: i },
      });
    await recompute(tx, q.id);
    await audit(tx, {
      actorId: ctx.userId,
      action: "quotation.create",
      entityType: "Quotation",
      entityId: q.id,
      after: input,
    });
    await clientEvent(tx, {
      clientId: client.id,
      type: "quotation",
      body: "كوتيشن جديد",
      data: { quotationId: q.id },
      actorId: ctx.userId,
    });
    const year = workDateOf(new Date()).slice(0, 4);
    const number = await nextNumber(tx, `QUOTATION-${year}`, `QUO-${year}-`);
    await tx.quotation.update({ where: { id: q.id }, data: { number } });
    return { quotationId: q.id, number };
  });
}

export async function updateQuotationHeader(ctx: Ctx, input: QuotationHeaderInput) {
  assertCan(ctx, "quotation.manage");
  return db.$transaction(async (tx) => {
    const q = await draftQuotation(tx, input.quotationId, input.expectedRevision);
    const cur = await tx.quotation.findUniqueOrThrow({
      where: { id: q.id },
      select: { discount: true, discountReason: true },
    });
    const discount = input.discount !== undefined ? D(input.discount) : cur.discount;
    const reason = input.discountReason !== undefined ? input.discountReason : cur.discountReason;
    if (discount.gt(0) && !reason) throw Validation("اكتب سبب الخصم", [{ message: "DISCOUNT_REASON_REQUIRED" }]);
    await recompute(tx, q.id, {
      discount,
      discountReason: discount.gt(0) ? reason : null,
      ...(input.validUntil !== undefined ? { validUntil: input.validUntil ? asDbDate(input.validUntil) : null } : {}),
      ...(input.terms !== undefined ? { terms: input.terms } : {}),
    });
    return { quotationId: q.id };
  });
}

export async function addQuotationLine(ctx: Ctx, input: QuotationLineInput) {
  assertCan(ctx, "quotation.manage");
  return db.$transaction(async (tx) => {
    const q = await draftQuotation(tx, input.quotationId);
    const last = await tx.quotationLine.findFirst({
      where: { quotationId: q.id },
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    });
    const sortOrder = (last?.sortOrder ?? -1) + 1;
    if (input.serviceId) {
      const data = await serviceLine(tx, input.serviceId, input.qty, input.unitPrice);
      if (input.description) data.description = input.description;
      await tx.quotationLine.create({ data: { ...data, quotationId: q.id, sortOrder } });
    } else {
      if (!input.description || input.unitPrice === undefined)
        throw Validation("البند الحر محتاج وصف وسعر", [{ message: "VALIDATION" }]);
      await tx.quotationLine.create({
        data: {
          quotationId: q.id,
          description: input.description,
          qty: D(input.qty),
          unitPrice: round4(input.unitPrice),
          lineTotal: D("0"),
          sortOrder,
        },
      });
    }
    await recompute(tx, q.id);
    return { quotationId: q.id };
  });
}

export async function updateQuotationLine(
  ctx: Ctx,
  input: { lineId: string; quotationId?: string; description?: string; qty?: string; unitPrice?: string },
) {
  assertCan(ctx, "quotation.manage");
  return db.$transaction(async (tx) => {
    const owner = await quotationOfLine(tx, input.lineId);
    if (input.quotationId && owner !== input.quotationId) throw NotFound("البند");
    const q = await draftQuotation(tx, owner);
    await tx.quotationLine.update({
      where: { id: input.lineId },
      data: {
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.qty !== undefined ? { qty: D(input.qty) } : {}),
        ...(input.unitPrice !== undefined ? { unitPrice: round4(input.unitPrice) } : {}),
      },
    });
    await recompute(tx, q.id);
    return { quotationId: q.id };
  });
}

export async function deleteQuotationLine(ctx: Ctx, lineId: string, quotationId?: string) {
  assertCan(ctx, "quotation.manage");
  return db.$transaction(async (tx) => {
    const owner = await quotationOfLine(tx, lineId);
    if (quotationId && owner !== quotationId) throw NotFound("البند");
    const q = await draftQuotation(tx, owner);
    await tx.quotationLine.delete({ where: { id: lineId } });
    await recompute(tx, q.id);
    return { quotationId: q.id };
  });
}

/** sha256 of what a sent quotation freezes (decimals at column scale). */
async function quotationHash(
  tx: Tx,
  id: string,
  bill: { name: string; phone: string | null; address: string | null },
  validUntil: string | null,
) {
  const q = await tx.quotation.findUniqueOrThrow({
    where: { id },
    include: { lines: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] } },
  });
  return createHash("sha256")
    .update(
      JSON.stringify({
        number: q.number,
        client: q.clientId,
        bill,
        validUntil,
        terms: q.terms,
        discount: q.discount.toFixed(2),
        discountReason: q.discountReason,
        subtotal: q.subtotal.toFixed(2),
        total: q.total.toFixed(2),
        lines: q.lines.map((l) => [
          l.serviceId,
          l.description,
          l.basisSnapshot,
          l.qty.toFixed(3),
          l.unitPrice.toFixed(4),
          l.lineTotal.toFixed(2),
        ]),
      }),
    )
    .digest("hex");
}

/** A version made with "new version" replaces its original here, in the same transaction, if it is still only SENT. */
export async function sendQuotation(ctx: Ctx, quotationId: string) {
  assertCan(ctx, "quotation.manage");
  return db.$transaction(async (tx) => {
    const q = await draftQuotation(tx, quotationId);
    const lines = await tx.quotationLine.count({ where: { quotationId: q.id } });
    if (lines === 0) throw Validation("الكوتيشن فاضي", [{ message: "QUOTATION_EMPTY" }]);
    const client = await tx.client.findUniqueOrThrow({
      where: { id: q.clientId },
      select: { name: true, phone: true, address: true },
    });
    const cur = await tx.quotation.findUniqueOrThrow({
      where: { id: q.id },
      select: { validUntil: true, versionOfId: true },
    });
    const s = await getSettings(tx, ["quotation.validityDays"]);
    const today = todayCairo();
    const validUntil =
      cur.validUntil && dateOnly(cur.validUntil) >= today
        ? cur.validUntil
        : asDbDate(addDays(today, s["quotation.validityDays"]));
    const bill = { name: client.name, phone: client.phone, address: client.address };
    const contentHash = await quotationHash(tx, q.id, bill, dateOnly(validUntil));
    // ONE update: status, sentAt, hash, validity and the bill-to snapshot (the DB guard requires them together)
    await tx.quotation.update({
      where: { id: q.id },
      data: {
        status: "SENT",
        sentAt: new Date(),
        sentById: ctx.userId,
        contentHash,
        validUntil,
        billToNameSnapshot: bill.name,
        billToPhoneSnapshot: bill.phone,
        billToAddressSnapshot: bill.address,
      },
    });
    // the sent quotation this one is a new version of closes as REJECTED, linked to the new one. One that was
    // accepted, rejected, expired or replaced meanwhile is left as it is (the draft's screen says so).
    let replaced = false;
    if (cur.versionOfId) {
      const old = await lockQuotation(tx, cur.versionOfId);
      if (old.clientId === q.clientId && old.status === "SENT") {
        await tx.quotation.update({
          where: { id: old.id },
          data: {
            status: "REJECTED",
            rejectedAt: new Date(),
            rejectReason: `استُبدل بـ ${q.number}`,
            decidedById: ctx.userId,
            replacedById: q.id,
          },
        });
        // a visit's quotation: the visit now points at the version the client has
        await tx.siteVisit.updateMany({ where: { quotationId: old.id }, data: { quotationId: q.id } });
        replaced = true;
      }
    }
    await audit(tx, {
      actorId: ctx.userId,
      action: "quotation.send",
      entityType: "Quotation",
      entityId: q.id,
      after: { contentHash, validUntil: dateOnly(validUntil) },
    });
    await clientEvent(tx, {
      clientId: q.clientId,
      type: "quotation_sent",
      body: q.number,
      data: { quotationId: q.id },
      actorId: ctx.userId,
    });
    await advanceStageInTx(tx, {
      clientId: q.clientId,
      to: "QUOTATION",
      event: "quotation.sent",
      entityType: "Quotation",
      entityId: q.id,
      actorId: ctx.userId,
    });
    return { status: "SENT" as const, contentHash, replaced };
  });
}

/** Client accepted / rejected (recorded by staff). Accepting a non-zero quotation creates a DRAFT invoice. */
export async function recordQuotationDecision(
  ctx: Ctx,
  input: { quotationId: string; decision: "ACCEPTED" | "REJECTED"; reason?: string | null },
) {
  assertCan(ctx, "quotation.manage");
  return db.$transaction(async (tx) => {
    const q = await lockQuotation(tx, input.quotationId);
    if (q.status !== "SENT") throw Conflict("NOT_SENT", "القرار بيتسجل على كوتيشن متبعت بس");
    if (input.decision === "ACCEPTED") {
      const v = await tx.quotation.findUniqueOrThrow({ where: { id: q.id }, select: { validUntil: true } });
      if (v.validUntil && dateOnly(v.validUntil) < todayCairo())
        throw Conflict("QUOTATION_EXPIRED", "صلاحية الكوتيشن خلصت؛ اعمل نسخة جديدة");
    }
    const now = new Date();
    await tx.quotation.update({
      where: { id: q.id },
      data:
        input.decision === "ACCEPTED"
          ? { status: "ACCEPTED", acceptedAt: now, decidedById: ctx.userId }
          : { status: "REJECTED", rejectedAt: now, rejectReason: input.reason!, decidedById: ctx.userId },
    });
    let invoiceId: string | null = null;
    if (input.decision === "ACCEPTED") {
      const head = await tx.quotation.findUniqueOrThrow({ where: { id: q.id }, select: { total: true } });
      if (head.total.gt(0)) invoiceId = await createInvoiceFromQuotationInTx(tx, q.id, ctx.userId);
      await notifyRoles(tx, ["ACCOUNTANT"], {
        type: "quotation.accepted",
        title: `العميل وافق على ${q.number}`,
        body: invoiceId ? "اتعملت فاتورة مسودة" : null,
        url: invoiceId ? `/finance/invoices/${invoiceId}` : `/quotations/${q.id}`,
      });
    }
    await audit(tx, {
      actorId: ctx.userId,
      action: "quotation.decision",
      entityType: "Quotation",
      entityId: q.id,
      after: { ...input, invoiceId },
    });
    await clientEvent(tx, {
      clientId: q.clientId,
      type: input.decision === "ACCEPTED" ? "quotation_accepted" : "quotation_rejected",
      body: input.reason ?? q.number,
      data: { quotationId: q.id, invoiceId },
      actorId: ctx.userId,
    });
    return { status: input.decision, invoiceId };
  });
}

/**
 * "New version": a new DRAFT copy. Copied from a SENT quotation it remembers its original (`versionOfId`), so sending
 * it replaces the original however long after and from wherever it is opened; asked twice, the same draft comes back.
 */
export async function duplicateQuotation(ctx: Ctx, quotationId: string) {
  assertCan(ctx, "quotation.manage");
  return db.$transaction(async (tx) => {
    await lockQuotation(tx, quotationId);
    const src = await tx.quotation.findUniqueOrThrow({
      where: { id: quotationId },
      include: { lines: { orderBy: { sortOrder: "asc" } } },
    });
    const versionOfId = src.status === "SENT" ? src.id : null;
    if (versionOfId) {
      const open = await tx.quotation.findFirst({
        where: { versionOfId, status: "DRAFT" },
        select: { id: true, number: true },
      });
      if (open) return { quotationId: open.id, number: open.number, replaces: versionOfId };
    }
    const s = await getSettings(tx, ["quotation.validityDays"]);
    const q = await tx.quotation.create({
      data: {
        number: `TMP-${randomUUID()}`,
        clientId: src.clientId,
        validUntil: asDbDate(addDays(todayCairo(), s["quotation.validityDays"])),
        terms: src.terms,
        createdById: ctx.userId,
        versionOfId,
      },
    });
    for (const l of src.lines)
      await tx.quotationLine.create({
        data: {
          quotationId: q.id,
          serviceId: l.serviceId,
          description: l.description,
          basisSnapshot: l.basisSnapshot,
          qty: l.qty,
          unitPrice: l.unitPrice,
          lineTotal: l.lineTotal,
          sortOrder: l.sortOrder,
        },
      });
    // the discount lands with the totals in one update (CHECK discount ≤ subtotal)
    await recompute(tx, q.id, { discount: src.discount, discountReason: src.discountReason });
    await audit(tx, {
      actorId: ctx.userId,
      action: "quotation.duplicate",
      entityType: "Quotation",
      entityId: q.id,
      after: { from: src.id },
    });
    const year = workDateOf(new Date()).slice(0, 4);
    const number = await nextNumber(tx, `QUOTATION-${year}`, `QUO-${year}-`);
    await tx.quotation.update({ where: { id: q.id }, data: { number } });
    return { quotationId: q.id, number, replaces: versionOfId };
  });
}

/**
 * A draft made by mistake: CANCELLED, never deleted (its number stays used). It was never sent, so no invoice and no
 * fee hang on it: the visit it was made from is free to get another quotation.
 */
export async function discardQuotation(ctx: Ctx, quotationId: string) {
  assertCan(ctx, "quotation.manage");
  return db.$transaction(async (tx) => {
    const q = await draftQuotation(tx, quotationId);
    await tx.quotation.update({ where: { id: q.id }, data: { status: "CANCELLED" } });
    const visit = await tx.siteVisit.findUnique({ where: { quotationId: q.id }, select: { id: true } });
    if (visit) await tx.siteVisit.update({ where: { id: visit.id }, data: { quotationId: null } });
    await audit(tx, {
      actorId: ctx.userId,
      action: "quotation.discard",
      entityType: "Quotation",
      entityId: q.id,
      after: { status: "CANCELLED", freedVisitId: visit?.id ?? null },
    });
    await clientEvent(tx, {
      clientId: q.clientId,
      type: "quotation_cancelled",
      body: q.number,
      data: { quotationId: q.id },
      actorId: ctx.userId,
    });
    return { status: "CANCELLED" as const };
  });
}

/** Nightly: SENT quotations past validUntil → EXPIRED. */
export async function expireSentQuotations(today = todayCairo()) {
  return db.$transaction(async (tx) => {
    const changed = await tx.$queryRaw<{ id: string }[]>`
      UPDATE "Quotation" SET "status" = 'EXPIRED' WHERE "status" = 'SENT' AND "validUntil" < ${asDbDate(today)} RETURNING "id"`;
    if (changed.length)
      await audit(tx, {
        actorId: null,
        action: "quotation.expire",
        entityType: "Quotation",
        entityId: today,
        after: { ids: changed.map((c) => c.id) },
      });
    return { expired: changed.length };
  });
}
