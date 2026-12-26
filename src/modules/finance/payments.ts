/**
 * Client finance writes (docs/modules/09 "Client finance"; defaults docs/plans/phase-7.md Q5–Q10): invoices from a
 * payment milestone or manual lines, voiding, payments allocated to the invoice a portal lock shows first and then
 * oldest-due-first (or as chosen), credit allocated later, payment voids. A payment that makes a lock's invoice PAID
 * releases the portal lock at once.
 *
 * Lock order (as phase 0 guards): payment → invoices sorted by id → portal locks → client chat → nextNumber last.
 */
import "server-only";
import { clientEvent } from "@/modules/crm/service";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, NotFound, Validation } from "@/lib/errors";
import {
  allocateInOrder,
  D,
  formatEGP,
  invoiceOpenAmount,
  quotationTotals,
  round2,
  sum,
  zMoneyPositive,
  zQty,
  zRate,
} from "@/lib/money";
import { asDbDate, cairoTimeToUtc, todayCairo } from "@/lib/time";
import { postCardInTx, postPaymentRequest } from "@/modules/chat/service";
import { notifyRoles } from "@/modules/notifications/service";
import { activeLock } from "@/modules/portal/lock";
import { notifyPortal } from "./notify";
import { allocationOrder } from "./order";
import { RECEIPT_REQUIRED_METHODS } from "./rules";

const id = z.string().min(1).max(64);

export type InvoiceStatus = "ISSUED" | "PARTIALLY_PAID" | "PAID";

/** Status from the paid amount (the DB CHECK ties them together). */
export function invoiceStatusFor(
  total: string | number | { toString(): string },
  paid: string | number | { toString(): string },
): InvoiceStatus {
  const p = D(paid.toString());
  if (!p.gt(0)) return "ISSUED";
  return p.gte(D(total.toString())) ? "PAID" : "PARTIALLY_PAID";
}

// ───────── invoices ─────────

/**
 * A cancelled project is not invoiced or planned (closed and handed-over ones still are). The shared row lock makes a
 * cancellation racing this wait; the database refuses it too (forbid_invoice_on_cancelled_project).
 */
export async function assertInvoiceable(tx: Tx, projectId: string) {
  const rows = await tx.$queryRaw<{ status: string; clientId: string }[]>`
    SELECT "status"::text AS "status", "clientId" FROM "Project" WHERE "id" = ${projectId} FOR SHARE`;
  if (!rows[0]) throw NotFound("المشروع");
  if (rows[0].status === "CANCELLED")
    throw Conflict("PROJECT_CANCELLED", "المشروع ملغي؛ مينفعش فواتير أو دفعات جديدة عليه");
  return rows[0];
}

/** DRAFT invoice for one payment milestone of a project (one live invoice per milestone). */
export async function createMilestoneInvoice(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "finance.manage");
  const { milestoneId } = z.object({ milestoneId: id }).parse(raw);
  return db
    .$transaction(async (tx) => {
      const head = await tx.paymentMilestone.findUnique({ where: { id: milestoneId }, select: { projectId: true } });
      if (!head) throw NotFound("الدفعة");
      await assertInvoiceable(tx, head.projectId);
      // the same row lock as an edit of the milestone: the invoice copies what was last saved
      await tx.$queryRaw`SELECT "id" FROM "PaymentMilestone" WHERE "id" = ${milestoneId} FOR UPDATE`;
      const m = await tx.paymentMilestone.findUnique({
        where: { id: milestoneId },
        select: {
          id: true,
          label: true,
          amount: true,
          dueDate: true,
          project: { select: { id: true, clientId: true } },
        },
      });
      if (!m) throw NotFound("الدفعة");
      if (!m.amount.gt(0)) throw Validation("قيمة الدفعة صفر", [{ message: "INVOICE_EMPTY" }]);
      const live = await tx.invoice.findFirst({
        where: { milestoneId, status: { not: "VOID" } },
        select: { id: true },
      });
      if (live) throw Conflict("MILESTONE_INVOICED", "الدفعة دي ليها فاتورة بالفعل");
      const amount = round2(m.amount);
      const inv = await tx.invoice.create({
        data: {
          clientId: m.project.clientId,
          projectId: m.project.id,
          milestoneId: m.id,
          dueDate: m.dueDate,
          subtotal: amount,
          discount: 0,
          total: amount,
          createdById: ctx.userId,
          lines: { create: [{ description: m.label, qty: 1, unitPrice: amount, lineTotal: amount }] },
        },
        select: { id: true },
      });
      await audit(tx, {
        actorId: ctx.userId,
        action: "invoice.create",
        entityType: "Invoice",
        entityId: inv.id,
        after: { milestoneId, total: amount.toFixed(2) },
      });
      return { invoiceId: inv.id };
    })
    .catch((e: unknown) => {
      // two clicks at once: the partial unique index (one live invoice per milestone) decides
      if ((e as { code?: string }).code === "P2002")
        throw Conflict("MILESTONE_INVOICED", "الدفعة دي ليها فاتورة بالفعل");
      throw e;
    });
}

const manualInput = z.object({
  projectId: id,
  dueDate: z.iso.date().optional().nullable(),
  lines: z
    .array(z.object({ description: z.string().trim().min(1).max(300), qty: zQty, unitPrice: zRate }))
    .min(1)
    .max(50),
});

/** DRAFT invoice with free lines for a project (extras, change orders billed apart). */
export async function createManualInvoice(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "finance.manage");
  const i = manualInput.parse(raw);
  const t = quotationTotals(
    i.lines.map((l) => ({ qty: l.qty, unitPrice: l.unitPrice })),
    "0",
  );
  if (!t.total.gt(0)) throw Validation("الفاتورة قيمتها صفر", [{ message: "INVOICE_EMPTY" }]);
  return db.$transaction(async (tx) => {
    const p = await assertInvoiceable(tx, i.projectId);
    const inv = await tx.invoice.create({
      data: {
        clientId: p.clientId,
        projectId: i.projectId,
        dueDate: i.dueDate ? asDbDate(i.dueDate) : null,
        subtotal: t.subtotal,
        discount: t.discount,
        total: t.total,
        createdById: ctx.userId,
        lines: {
          create: i.lines.map((l, k) => ({
            description: l.description,
            qty: l.qty,
            unitPrice: l.unitPrice,
            lineTotal: t.lineTotals[k]!,
          })),
        },
      },
      select: { id: true },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "invoice.create",
      entityType: "Invoice",
      entityId: inv.id,
      after: { projectId: i.projectId, total: t.total.toFixed(2) },
    });
    return { invoiceId: inv.id };
  });
}

/** Void an issued invoice that has no live payments and no active portal lock showing it. */
export async function voidInvoice(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "finance.manage");
  const i = z.object({ invoiceId: id, reason: z.string().trim().min(3).max(500) }).parse(raw);
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ status: string; paidAmount: string }[]>`
      SELECT "status"::text AS "status", "paidAmount"::text AS "paidAmount" FROM "Invoice" WHERE "id" = ${i.invoiceId} FOR UPDATE`;
    const inv = rows[0];
    if (!inv) throw NotFound("الفاتورة");
    if (inv.status === "DRAFT") throw Conflict("INVOICE_DRAFT", "الفاتورة لسه مسودة؛ امسحها بدل ما تلغيها");
    if (inv.status === "VOID") throw Conflict("INVOICE_VOID", "الفاتورة ملغية بالفعل");
    if (D(inv.paidAmount).gt(0)) throw Conflict("INVOICE_HAS_PAYMENTS", "الفاتورة عليها دفعات؛ الغي الدفعات الأول");
    const lock = await tx.portalLock.findFirst({
      where: { invoiceId: i.invoiceId, releasedAt: null },
      select: { id: true },
    });
    if (lock) throw Conflict("INVOICE_LOCKS_PORTAL", "البوابة مقفولة على الفاتورة دي؛ افتحها الأول");
    await tx.invoice.update({
      where: { id: i.invoiceId },
      data: { status: "VOID", voidReason: i.reason, voidedAt: new Date(), voidedById: ctx.userId },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "invoice.void",
      entityType: "Invoice",
      entityId: i.invoiceId,
      after: { reason: i.reason },
    });
    return { invoiceId: i.invoiceId };
  });
}

// ───────── payments ─────────

/**
 * A receipt photo or PDF of this client's payment: a finance upload tied to nothing yet (the person recording it), the
 * client's own file, or one of their sites'. One file is the receipt of one payment.
 */
async function assertReceipt(tx: Tx, ctx: Ctx, assetId: string, clientId: string) {
  await tx.$queryRaw`SELECT "id" FROM "MediaAsset" WHERE "id" = ${assetId} FOR NO KEY UPDATE`;
  const m = await tx.mediaAsset.findUnique({
    where: { id: assetId },
    select: {
      kind: true,
      uploadedById: true,
      clientId: true,
      siteVisitId: true,
      project: { select: { clientId: true } },
    },
  });
  const theirs = !!m && (m.clientId === clientId || m.project?.clientId === clientId);
  const untied = !!m && !m.clientId && !m.project && !m.siteVisitId && m.uploadedById === ctx.userId;
  const used = await tx.clientPayment.count({ where: { receiptAssetId: assetId } });
  if (!m || !["RECEIPT", "PHOTO"].includes(m.kind) || !(theirs || untied) || used)
    throw Validation("صورة الإيصال مش صالحة", [{ path: ["receiptAssetId"], message: "RECEIPT_INVALID" }]);
}

/** Add the missing receipt of a recorded payment, once. */
export async function attachPaymentReceipt(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "finance.manage");
  const i = z.object({ paymentId: id, receiptAssetId: id }).parse(raw);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "ClientPayment" WHERE "id" = ${i.paymentId} FOR UPDATE`;
    const p = await tx.clientPayment.findUnique({
      where: { id: i.paymentId },
      select: { clientId: true, voidedAt: true, receiptAssetId: true },
    });
    if (!p) throw NotFound("الدفعة");
    if (p.voidedAt) throw Conflict("PAYMENT_VOID", "الدفعة ملغية");
    if (p.receiptAssetId) throw Conflict("RECEIPT_EXISTS", "الدفعة دي ليها إيصال بالفعل");
    await assertReceipt(tx, ctx, i.receiptAssetId, p.clientId);
    await tx.clientPayment.update({ where: { id: i.paymentId }, data: { receiptAssetId: i.receiptAssetId } });
    await audit(tx, {
      actorId: ctx.userId,
      action: "payment.receipt",
      entityType: "ClientPayment",
      entityId: i.paymentId,
      after: { receiptAssetId: i.receiptAssetId },
    });
    return { paymentId: i.paymentId };
  });
}

const paymentInput = z.object({
  clientId: id,
  amount: zMoneyPositive,
  method: z.enum(["CASH", "BANK_TRANSFER", "INSTAPAY", "CHEQUE", "ONLINE"]),
  reference: z.string().trim().max(120).optional().nullable(),
  receivedAt: z.iso.date(),
  receiptAssetId: id.optional().nullable(),
  /**
   * The split as the accountant chose it (an empty one keeps everything as credit); omitted → the locked invoice, then
   * oldest due first across the client's open invoices. What is not allocated stays as credit.
   */
  allocations: z
    .array(z.object({ invoiceId: id, amount: zMoneyPositive }))
    .max(50)
    .optional()
    .nullable(),
  clientMutationId: z.string().uuid(),
});

type Alloc = { invoiceId: string; amount: ReturnType<typeof round2> };

/**
 * Locks the client's open invoices (sorted by id) and returns them in the order money is applied when nobody chose a
 * split: the invoice an active portal lock shows comes first, so paying what the lock card asks for opens the portal
 * (docs/modules/09 acceptance) even when an older invoice is still open; then oldest due first.
 */
async function openInvoices(tx: Tx, clientId: string) {
  const ids = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Invoice" WHERE "clientId" = ${clientId} AND "status" IN ('ISSUED', 'PARTIALLY_PAID')
    ORDER BY "id" FOR UPDATE`;
  const rows = await tx.invoice.findMany({
    where: { id: { in: ids.map((r) => r.id) } },
    select: { id: true, number: true, total: true, paidAmount: true, dueDate: true, issueDate: true, projectId: true },
  });
  const locks = await tx.portalLock.findMany({
    where: { invoiceId: { in: rows.map((r) => r.id) }, releasedAt: null },
    select: { invoiceId: true },
  });
  return allocationOrder(
    rows.map((r) => ({ ...r, paid: D(r.paidAmount.toString()), open: invoiceOpenAmount(r.total, r.paidAmount) })),
    new Set(locks.map((l) => l.invoiceId)),
  );
}

/** Writes allocations, moves each invoice's paidAmount/status, releases locks whose invoice is now PAID. */
async function applyAllocations(
  tx: Tx,
  ctx: Ctx,
  paymentId: string,
  allocs: Alloc[],
  open: Awaited<ReturnType<typeof openInvoices>>,
) {
  const released: string[] = [];
  for (const a of allocs) {
    const inv = open.find((x) => x.id === a.invoiceId)!;
    await tx.paymentAllocation.create({ data: { paymentId, invoiceId: a.invoiceId, amount: a.amount } });
    const paid = round2(inv.paid.plus(a.amount));
    // kept current: credit from two payments may land on the same invoice in one go
    inv.paid = paid;
    inv.open = invoiceOpenAmount(inv.total, paid);
    const status = invoiceStatusFor(inv.total, paid);
    await tx.invoice.update({ where: { id: a.invoiceId }, data: { paidAmount: paid, status } });
    if (status === "PAID") {
      const locks = await tx.portalLock.findMany({
        where: { invoiceId: a.invoiceId, releasedAt: null },
        select: { id: true, projectId: true },
      });
      for (const l of locks) {
        const done = await tx.portalLock.updateMany({
          where: { id: l.id, releasedAt: null },
          data: { releasedAt: new Date(), releasedByPaymentId: paymentId },
        });
        if (done.count !== 1) continue;
        await audit(tx, {
          actorId: ctx.userId,
          action: "portal.unlock",
          entityType: "PortalLock",
          entityId: l.id,
          after: { byPayment: paymentId, invoiceId: a.invoiceId },
        });
        released.push(l.projectId);
        await notifyPortal(tx, ctx.userId, l.projectId, "unlocked");
      }
    }
  }
  return released;
}

/** The stored result of an earlier call with the same clientMutationId (409 if the payload differs). */
async function paymentReplay(clientMutationId: string, clientId: string, amount: string) {
  const p = await db.clientPayment.findUnique({
    where: { clientMutationId },
    select: {
      id: true,
      clientId: true,
      amount: true,
      allocations: { select: { amount: true } },
      releasedLocks: { select: { projectId: true } },
    },
  });
  if (!p) return null;
  if (p.clientId !== clientId || !D(p.amount.toString()).eq(D(amount)))
    throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم لدفعة تانية");
  return {
    paymentId: p.id,
    replay: true,
    released: p.releasedLocks.map((l) => l.projectId),
    allocated: round2(p.allocations.reduce((s, a) => s.plus(D(a.amount.toString())), D("0"))).toFixed(2),
  };
}

/**
 * Record a client payment (owner/accountant). Idempotent by clientMutationId. Allocations are checked against
 * each invoice's open amount under the invoice locks (and by the DB cap); the remainder stays as client credit.
 */
export async function recordPayment(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "finance.manage");
  const i = paymentInput.parse(raw);
  const prev = await paymentReplay(i.clientMutationId, i.clientId, i.amount);
  if (prev) return prev;
  if (i.receivedAt > todayCairo())
    throw Validation("تاريخ الدفعة في المستقبل", [{ path: ["receivedAt"], message: "FUTURE_DATE" }]);
  const r = await db
    .$transaction(async (tx) => {
      const client = await tx.client.findUnique({ where: { id: i.clientId }, select: { id: true, name: true } });
      if (!client) throw NotFound("العميل");
      if (i.receiptAssetId) await assertReceipt(tx, ctx, i.receiptAssetId, i.clientId);
      else if (RECEIPT_REQUIRED_METHODS.includes(i.method))
        throw Validation("لازم صورة إيصال التحويل أو الشيك", [
          { path: ["receiptAssetId"], message: "PAYMENT_RECEIPT_REQUIRED" },
        ]);
      const payment = await tx.clientPayment.create({
        data: {
          clientId: i.clientId,
          amount: i.amount,
          method: i.method,
          reference: i.reference ?? null,
          receiptAssetId: i.receiptAssetId ?? null,
          receivedAt: asDbDate(i.receivedAt),
          recordedById: ctx.userId,
          clientMutationId: i.clientMutationId,
        },
        select: { id: true },
      });
      const open = await openInvoices(tx, i.clientId);
      let allocs: Alloc[];
      if (i.allocations) {
        allocs = i.allocations.map((a) => ({ invoiceId: a.invoiceId, amount: round2(a.amount) }));
        if (new Set(allocs.map((a) => a.invoiceId)).size !== allocs.length)
          throw Validation("فاتورة متكررة في التوزيع", [{ message: "ALLOCATION_DUPLICATE" }]);
        let left = round2(i.amount);
        for (const a of allocs) {
          const inv = open.find((x) => x.id === a.invoiceId);
          if (!inv) throw Validation("الفاتورة مش مفتوحة لعميل ده", [{ message: "ALLOCATION_INVOICE" }]);
          if (a.amount.gt(inv.open))
            throw Validation("المبلغ أكبر من المتبقي على الفاتورة", [{ message: "ALLOCATION_OVER_OPEN" }]);
          left = round2(left.minus(a.amount));
        }
        if (left.isNegative())
          throw Validation("التوزيع أكبر من قيمة الدفعة", [{ message: "ALLOCATION_OVER_PAYMENT" }]);
      } else {
        allocs = allocateInOrder(
          i.amount,
          open.map((x) => ({ id: x.id, open: x.open })),
        ).allocations;
      }
      const released = await applyAllocations(tx, ctx, payment.id, allocs, open);
      const allocated = round2(allocs.reduce((s, a) => s.plus(a.amount), D("0")));
      // a card in each affected project's client chat, with that project's own share
      const share = new Map<string, ReturnType<typeof round2>>();
      for (const a of allocs) {
        const projectId = open.find((x) => x.id === a.invoiceId)!.projectId;
        if (projectId) share.set(projectId, round2((share.get(projectId) ?? D("0")).plus(a.amount)));
      }
      for (const [projectId, amount] of [...share.entries()].sort(([x], [y]) => x.localeCompare(y)))
        await postCardInTx(tx, projectId, "CLIENT", ctx.userId, {
          type: "payment_received",
          amount: amount.toFixed(2),
        });
      await audit(tx, {
        actorId: ctx.userId,
        action: "payment.record",
        entityType: "ClientPayment",
        entityId: payment.id,
        after: {
          amount: i.amount,
          method: i.method,
          allocations: allocs.map((a) => ({ invoiceId: a.invoiceId, amount: a.amount.toFixed(2) })),
          released,
        },
      });
      await clientEvent(tx, {
        clientId: i.clientId,
        type: "payment",
        data: { paymentId: payment.id, amount: round2(i.amount).toFixed(2) },
        actorId: ctx.userId,
      });
      await notifyPayment(tx, ctx.userId, i.amount, client.name);
      return { paymentId: payment.id, replay: false, released, allocated: allocated.toFixed(2) };
    })
    .catch(async (e: unknown) => {
      if ((e as { code?: string }).code === "P2002") {
        const again = await paymentReplay(i.clientMutationId, i.clientId, i.amount);
        if (again) return again;
      }
      throw e;
    });
  await afterMoney(r.paymentId);
  return r;
}

/**
 * Allocate a payment's unallocated credit (the locked invoice, then oldest due first, unless chosen). The invoice may
 * be one this payment already paid part of: it reopened when another payment on it was voided.
 */
export async function allocateCredit(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "finance.manage");
  const i = z
    .object({
      paymentId: id,
      allocations: z
        .array(z.object({ invoiceId: id, amount: zMoneyPositive }))
        .max(50)
        .optional()
        .nullable(),
    })
    .parse(raw);
  const r = await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ clientId: string; amount: string; voidedAt: Date | null }[]>`
      SELECT "clientId", "amount"::text AS "amount", "voidedAt" FROM "ClientPayment" WHERE "id" = ${i.paymentId} FOR UPDATE`;
    const p = rows[0];
    if (!p) throw NotFound("الدفعة");
    if (p.voidedAt) throw Conflict("PAYMENT_VOID", "الدفعة ملغية");
    const used = await tx.paymentAllocation.aggregate({ where: { paymentId: i.paymentId }, _sum: { amount: true } });
    const credit = round2(D(p.amount).minus(D(used._sum.amount?.toString() ?? "0")));
    if (!credit.gt(0)) throw Conflict("NO_CREDIT", "مفيش رصيد متبقي في الدفعة دي");
    const open = await openInvoices(tx, p.clientId);
    const candidates = open.filter((x) => x.open.gt(0));
    let allocs: Alloc[];
    if (i.allocations?.length) {
      allocs = i.allocations.map((a) => ({ invoiceId: a.invoiceId, amount: round2(a.amount) }));
      if (new Set(allocs.map((a) => a.invoiceId)).size !== allocs.length)
        throw Validation("فاتورة متكررة في التوزيع", [{ message: "ALLOCATION_DUPLICATE" }]);
      let left = credit;
      for (const a of allocs) {
        const inv = candidates.find((x) => x.id === a.invoiceId);
        if (!inv || a.amount.gt(inv.open)) throw Validation("التوزيع مش صالح", [{ message: "ALLOCATION_OVER_OPEN" }]);
        left = round2(left.minus(a.amount));
      }
      if (left.isNegative()) throw Validation("التوزيع أكبر من الرصيد", [{ message: "ALLOCATION_OVER_PAYMENT" }]);
    } else
      allocs = allocateInOrder(
        credit,
        candidates.map((x) => ({ id: x.id, open: x.open })),
      ).allocations;
    if (allocs.length === 0) throw Conflict("NOTHING_TO_ALLOCATE", "مفيش فواتير مفتوحة للعميل");
    const released = await applyAllocations(tx, ctx, i.paymentId, allocs, open);
    await audit(tx, {
      actorId: ctx.userId,
      action: "payment.allocate",
      entityType: "ClientPayment",
      entityId: i.paymentId,
      after: { allocations: allocs.map((a) => ({ invoiceId: a.invoiceId, amount: a.amount.toFixed(2) })), released },
    });
    return { paymentId: i.paymentId, released };
  });
  await afterMoney(i.paymentId);
  return r;
}

/** Void a payment with a reason: its allocations stop counting and the invoices reopen. Never re-locks a portal. */
export async function voidPayment(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "finance.manage");
  const i = z.object({ paymentId: id, reason: z.string().trim().min(3).max(500) }).parse(raw);
  const r = await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ voidedAt: Date | null }[]>`
      SELECT "voidedAt" FROM "ClientPayment" WHERE "id" = ${i.paymentId} FOR UPDATE`;
    if (!rows[0]) throw NotFound("الدفعة");
    if (rows[0].voidedAt) throw Conflict("PAYMENT_VOID", "الدفعة ملغية بالفعل");
    const allocs = await tx.paymentAllocation.findMany({
      where: { paymentId: i.paymentId },
      orderBy: { invoiceId: "asc" },
    });
    if (allocs.length)
      await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ANY(${allocs.map((a) => a.invoiceId)}) ORDER BY "id" FOR UPDATE`;
    await tx.clientPayment.update({
      where: { id: i.paymentId },
      data: { voidedAt: new Date(), voidReason: i.reason, voidedById: ctx.userId },
    });
    for (const a of allocs) {
      const inv = await tx.invoice.findUniqueOrThrow({
        where: { id: a.invoiceId },
        select: { total: true, paidAmount: true, status: true },
      });
      const paid = round2(D(inv.paidAmount.toString()).minus(D(a.amount.toString())));
      const next = paid.isNegative() ? D("0") : paid;
      await tx.invoice.update({
        where: { id: a.invoiceId },
        data: { paidAmount: next, ...(inv.status === "VOID" ? {} : { status: invoiceStatusFor(inv.total, next) }) },
      });
    }
    const voided = await tx.clientPayment.findUniqueOrThrow({
      where: { id: i.paymentId },
      select: { clientId: true, amount: true },
    });
    await clientEvent(tx, {
      clientId: voided.clientId,
      type: "payment_void",
      body: i.reason,
      data: { paymentId: i.paymentId, amount: voided.amount.toFixed(2) },
      actorId: ctx.userId,
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "payment.void",
      entityType: "ClientPayment",
      entityId: i.paymentId,
      after: { reason: i.reason, invoices: [...new Set(allocs.map((a) => a.invoiceId))] },
    });
    return { paymentId: i.paymentId };
  });
  await afterMoney(i.paymentId);
  return r;
}

/** "ادفع من الرصيد": the client's unused money pays this invoice, the oldest payment's first. */
export async function applyCreditToInvoice(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "finance.manage");
  const i = z.object({ invoiceId: id }).parse(raw);
  const r = await db.$transaction(async (tx) => {
    const head = await tx.invoice.findUnique({ where: { id: i.invoiceId }, select: { clientId: true } });
    if (!head) throw NotFound("الفاتورة");
    // payments first, then invoices (the lock order)
    await tx.$queryRaw`
      SELECT "id" FROM "ClientPayment" WHERE "clientId" = ${head.clientId} AND "voidedAt" IS NULL
      ORDER BY "id" FOR UPDATE`;
    const payments = await tx.clientPayment.findMany({
      where: { clientId: head.clientId, voidedAt: null },
      orderBy: [{ receivedAt: "asc" }, { createdAt: "asc" }],
      select: { id: true, amount: true, allocations: { select: { amount: true } } },
    });
    const open = await openInvoices(tx, head.clientId);
    const target = open.find((x) => x.id === i.invoiceId);
    if (!target) throw Validation("الفاتورة مش مفتوحة", [{ message: "INVOICE_NOT_OPEN" }]);
    let applied = D("0");
    const used: string[] = [];
    const released: string[] = [];
    for (const p of payments) {
      if (!target.open.gt(0)) break;
      const credit = invoiceOpenAmount(p.amount, sum(p.allocations.map((a) => a.amount.toString())));
      if (!credit.gt(0)) continue;
      const amount = round2(credit.gt(target.open) ? target.open : credit);
      released.push(...(await applyAllocations(tx, ctx, p.id, [{ invoiceId: target.id, amount }], open)));
      applied = applied.plus(amount);
      used.push(p.id);
      await audit(tx, {
        actorId: ctx.userId,
        action: "payment.allocate",
        entityType: "ClientPayment",
        entityId: p.id,
        after: { allocations: [{ invoiceId: target.id, amount: amount.toFixed(2) }] },
      });
    }
    if (!used.length) throw Conflict("NO_CREDIT", "العميل مالوش رصيد متبقي");
    return { applied: applied.toFixed(2), released, used };
  });
  for (const paymentId of r.used) await afterMoney(paymentId);
  return { applied: r.applied, released: r.released };
}

/**
 * "ابعت طلب سداد في الشات" on an open invoice of a project: once a day per invoice, and not while the portal is
 * locked (the lock already shows the invoice).
 */
export async function requestPayment(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "finance.manage");
  const i = z.object({ invoiceId: id }).parse(raw);
  return db.$transaction(async (tx) => {
    // the invoice row serialises two clicks: the second one finds the first's audit row
    await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${i.invoiceId} FOR UPDATE`;
    const inv = await tx.invoice.findUnique({ where: { id: i.invoiceId }, select: { projectId: true } });
    if (!inv) throw NotFound("الفاتورة");
    if (inv.projectId && (await activeLock(inv.projectId, new Date(), tx)))
      throw Conflict("PORTAL_LOCKED_REQUEST", "البوابة مقفولة والعميل شايف الفاتورة بالفعل");
    const today = await tx.auditLog.count({
      where: {
        entityType: "Invoice",
        entityId: i.invoiceId,
        action: "invoice.requestPayment",
        at: { gte: cairoTimeToUtc(todayCairo(), "00:00") },
      },
    });
    if (today) throw Conflict("REQUESTED_TODAY", "طلب السداد اتبعت النهارده؛ ابعته تاني بكرة");
    return postPaymentRequest(tx, ctx.userId, i.invoiceId);
  });
}

/** After commit: lock rules of the projects the payment touched are evaluated again (never inside the payment). */
async function afterMoney(paymentId: string) {
  const projects = await db.paymentAllocation.findMany({
    where: { paymentId },
    select: { invoice: { select: { projectId: true } } },
  });
  const { evaluateProject } = await import("./lock");
  for (const p of new Set(projects.map((x) => x.invoice.projectId).filter((x): x is string => !!x)))
    await evaluateProject(p).catch(() => undefined);
}

/** Tells the rest of the office that a payment arrived (docs/modules/11 "payment recorded"); not the one who typed it. */
async function notifyPayment(tx: Tx, actorId: string, amount: string, clientName: string) {
  await notifyRoles(
    tx,
    ["OWNER", "ACCOUNTANT"],
    {
      type: "payment.recorded",
      title: "دفعة اتسجلت",
      body: `${clientName} — ${formatEGP(amount)}`,
      url: "/finance/payments",
    },
    { exceptUserId: actorId },
  );
}
