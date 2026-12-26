/**
 * Client invoices (docs/modules/09-custody-finance-portal.md). Phase 3: invoices from accepted quotations — DRAFT,
 * edit due date, delete, ISSUE (gapless INV-YYYY-NNNN + bill-to snapshot in one update). Payments, allocations,
 * voiding and portal locks arrive in phase 7. Lock order: Quotation → Invoice → Sequence (last).
 */
import "server-only";
import { clientEvent } from "@/modules/crm/service";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, NotFound, Validation } from "@/lib/errors";
import { quotationTotals } from "@/lib/money";
import { nextNumber } from "@/lib/sequence";
import { addDays, asDbDate, dateOnly, todayCairo, workDateOf } from "@/lib/time";
import { getSettings } from "@/modules/settings/service";
import { assertInvoiceable } from "./payments";

/** DRAFT invoice copying the quotation's lines and discount. Runs inside the quotation decision transaction. */
export async function createInvoiceFromQuotationInTx(tx: Tx, quotationId: string, actorId: string): Promise<string> {
  const q = await tx.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    include: { lines: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] } },
  });
  const t = quotationTotals(
    q.lines.map((l) => ({ qty: l.qty, unitPrice: l.unitPrice })),
    q.discount,
  );
  const inv = await tx.invoice.create({
    data: {
      clientId: q.clientId,
      quotationId: q.id,
      subtotal: t.subtotal,
      discount: t.discount,
      total: t.total,
      createdById: actorId,
      lines: {
        create: q.lines.map((l, i) => ({
          description: l.description,
          qty: l.qty,
          unitPrice: l.unitPrice,
          lineTotal: t.lineTotals[i]!,
        })),
      },
    },
    select: { id: true },
  });
  await audit(tx, {
    actorId,
    action: "invoice.create",
    entityType: "Invoice",
    entityId: inv.id,
    after: { quotationId, total: t.total },
  });
  return inv.id;
}

/**
 * An invoiced quotation whose invoices are all void gets a new draft with the same amounts (an issued invoice is never
 * corrected in place). The quotation row lock makes two clicks at once give one invoice.
 */
export async function reinvoiceQuotation(ctx: Ctx, input: { quotationId: string }) {
  assertCan(ctx, "finance.manage");
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ status: string }[]>`
      SELECT "status"::text AS "status" FROM "Quotation" WHERE "id" = ${input.quotationId} FOR UPDATE`;
    if (!rows[0]) throw NotFound("الكوتيشن");
    const live = await tx.invoice.count({ where: { quotationId: input.quotationId, status: { not: "VOID" } } });
    if (live) throw Conflict("QUOTATION_HAS_INVOICE", "الكوتيشن عليه فاتورة بالفعل");
    if (rows[0].status !== "INVOICED")
      throw Conflict("QUOTATION_NOT_INVOICED", "الفاتورة الجديدة بتتعمل بعد إلغاء فاتورة الكوتيشن");
    return { invoiceId: await createInvoiceFromQuotationInTx(tx, input.quotationId, ctx.userId) };
  });
}

async function lockInvoice(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<{ id: string; status: string; quotationId: string | null; clientId: string }[]>`
    SELECT "id", "status"::text AS "status", "quotationId", "clientId" FROM "Invoice" WHERE "id" = ${id} FOR UPDATE`;
  if (!rows[0]) throw NotFound("الفاتورة");
  return rows[0];
}

export async function issueInvoice(
  ctx: Ctx,
  input: { invoiceId: string; issueDate?: string | null; dueDate?: string | null },
) {
  assertCan(ctx, "finance.manage");
  return db.$transaction(async (tx) => {
    // lock order: quotation first (if any), then the invoice
    const head = await tx.invoice.findUnique({ where: { id: input.invoiceId }, select: { quotationId: true } });
    if (!head) throw NotFound("الفاتورة");
    if (head.quotationId) await tx.$queryRaw`SELECT "id" FROM "Quotation" WHERE "id" = ${head.quotationId} FOR UPDATE`;
    const inv = await lockInvoice(tx, input.invoiceId);
    if (inv.status !== "DRAFT") throw Conflict("INVOICE_ISSUED", "الفاتورة اتصدرت قبل كده");
    const full = await tx.invoice.findUniqueOrThrow({ where: { id: inv.id }, include: { lines: true } });
    // a draft made before the project was cancelled is not issued afterwards
    if (full.projectId) await assertInvoiceable(tx, full.projectId);
    if (full.lines.length === 0 || !full.total.gt(0))
      throw Validation("الفاتورة فاضية أو قيمتها صفر", [{ message: "INVOICE_EMPTY" }]);
    const client = await tx.client.findUniqueOrThrow({
      where: { id: inv.clientId },
      select: { name: true, phone: true, address: true },
    });
    const s = await getSettings(tx, ["finance.invoice.dueDays"]);
    const today = todayCairo();
    const issueDate = input.issueDate ?? today;
    // the number's year comes from today: no future dates and no back-dating into another year
    if (issueDate > today || issueDate.slice(0, 4) !== today.slice(0, 4))
      throw Validation("تاريخ الفاتورة لازم يكون من السنة دي ومش بعد النهارده", [{ message: "INVOICE_DATE_RANGE" }]);
    const dueDate =
      input.dueDate ?? (full.dueDate ? dateOnly(full.dueDate) : addDays(issueDate, s["finance.invoice.dueDays"]));
    if (dueDate < issueDate) throw Validation("تاريخ الاستحقاق قبل تاريخ الفاتورة", [{ message: "DUE_BEFORE_ISSUE" }]);
    if (head.quotationId) {
      const q = await tx.quotation.findUniqueOrThrow({ where: { id: head.quotationId }, select: { status: true } });
      if (q.status === "ACCEPTED")
        await tx.quotation.update({ where: { id: head.quotationId }, data: { status: "INVOICED" } });
    }
    const year = workDateOf(new Date()).slice(0, 4);
    const number = await nextNumber(tx, `INVOICE-${year}`, `INV-${year}-`);
    // ONE update: status, number, dates and the bill-to snapshot (CHECKs require them together)
    await tx.invoice.update({
      where: { id: inv.id },
      data: {
        status: "ISSUED",
        number,
        issueDate: asDbDate(issueDate),
        dueDate: asDbDate(dueDate),
        billToNameSnapshot: client.name,
        billToPhoneSnapshot: client.phone,
        billToAddressSnapshot: client.address,
      },
    });
    await clientEvent(tx, {
      clientId: inv.clientId,
      type: "invoice_issued",
      body: number,
      data: { invoiceId: inv.id },
      actorId: ctx.userId,
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "invoice.issue",
      entityType: "Invoice",
      entityId: inv.id,
      after: { number, issueDate, dueDate, total: full.total },
    });
    return { invoiceId: inv.id, number };
  });
}

export async function updateDraftInvoice(ctx: Ctx, input: { invoiceId: string; dueDate: string | null }) {
  assertCan(ctx, "finance.manage");
  return db.$transaction(async (tx) => {
    const inv = await lockInvoice(tx, input.invoiceId);
    if (inv.status !== "DRAFT") throw Conflict("INVOICE_ISSUED", "الفاتورة اتصدرت قبل كده");
    await tx.invoice.update({
      where: { id: inv.id },
      data: { dueDate: input.dueDate ? asDbDate(input.dueDate) : null },
    });
    return { invoiceId: inv.id };
  });
}

export async function deleteDraftInvoice(ctx: Ctx, invoiceId: string) {
  assertCan(ctx, "finance.manage");
  return db.$transaction(async (tx) => {
    const inv = await lockInvoice(tx, invoiceId);
    if (inv.status !== "DRAFT") throw Conflict("INVOICE_ISSUED", "الفاتورة اتصدرت قبل كده");
    // an accepted quotation keeps its invoice (deleting it would leave the quotation with no way to be invoiced)
    if (inv.quotationId) throw Conflict("INVOICE_FROM_QUOTATION", "فاتورة الكوتيشن مينفعش تتمسح؛ صدّرها أو عدّل تاريخها");
    await tx.invoiceLine.deleteMany({ where: { invoiceId } });
    await tx.invoice.delete({ where: { id: invoiceId } });
    await audit(tx, { actorId: ctx.userId, action: "invoice.delete", entityType: "Invoice", entityId: invoiceId });
    return { ok: true };
  });
}
