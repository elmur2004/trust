/** Invoice reads for staff (finance.view [O, M, A]). Clients get invoice.viewOwn through the portal (phase 7). */
import "server-only";
import type { InvoiceStatus, Prisma } from "@/generated/prisma/client";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { idsMatching } from "@/lib/arabic-search";
import { invoiceOpenAmount, moneyDiff, round2, sum } from "@/lib/money";
import { cairoTimeToUtc, dateOnly, todayCairo } from "@/lib/time";
import { activeLock } from "@/modules/portal/lock";
import { allocationOrder } from "./order";
import { positionTrend, projectPosition } from "./position";

export async function listInvoices(ctx: Ctx, f: { status?: InvoiceStatus; clientId?: string; page: number }) {
  assertCan(ctx, "finance.view");
  const where: Prisma.InvoiceWhereInput = {
    ...(f.status ? { status: f.status } : {}),
    ...(f.clientId ? { clientId: f.clientId } : {}),
  };
  const [total, rows] = await Promise.all([
    db.invoice.count({ where }),
    db.invoice.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (f.page - 1) * 30,
      take: 30,
      select: {
        id: true,
        number: true,
        status: true,
        total: true,
        paidAmount: true,
        issueDate: true,
        dueDate: true,
        createdAt: true,
        client: { select: { id: true, name: true } },
        quotation: { select: { id: true, number: true } },
        project: { select: { id: true, code: true } },
      },
    }),
  ]);
  return {
    total,
    pageSize: 30,
    rows: rows.map((i) => ({
      id: i.id,
      number: i.number,
      status: i.status,
      total: i.total.toFixed(2),
      paidAmount: i.paidAmount.toFixed(2),
      issueDate: i.issueDate ? dateOnly(i.issueDate) : null,
      dueDate: i.dueDate ? dateOnly(i.dueDate) : null,
      createdAt: i.createdAt.toISOString(),
      client: i.client,
      quotation: i.quotation,
      project: i.project,
    })),
  };
}

export async function getInvoice(ctx: Ctx, id: string) {
  assertCan(ctx, "finance.view");
  const i = await db.invoice.findUnique({
    where: { id },
    include: {
      client: { select: { id: true, name: true, code: true, phone: true, address: true } },
      lines: { orderBy: { id: "asc" } },
      quotation: { select: { id: true, number: true } },
      project: { select: { id: true, code: true, name: true } },
    },
  });
  if (!i) return null;
  const open = i.status === "ISSUED" || i.status === "PARTIALLY_PAID";
  const [allocations, locks, requested] = await Promise.all([
    db.paymentAllocation.findMany({
      where: { invoiceId: id },
      select: {
        amount: true,
        payment: {
          select: {
            id: true,
            method: true,
            reference: true,
            receivedAt: true,
            voidedAt: true,
            voidReason: true,
            receiptAsset: receiptSelect,
          },
        },
      },
    }),
    db.portalLock.findMany({ where: { invoiceId: id, releasedAt: null }, select: { id: true } }),
    db.auditLog.count({
      where: {
        entityType: "Invoice",
        entityId: id,
        action: "invoice.requestPayment",
        at: { gte: cairoTimeToUtc(todayCairo(), "00:00") },
      },
    }),
  ]);
  const portalClosed = i.project ? !!(await activeLock(i.project.id)) : false;
  // a void invoice of a quotation left with no other invoice can be made again
  const canReinvoice =
    i.status === "VOID" &&
    !!i.quotationId &&
    !(await db.invoice.count({ where: { quotationId: i.quotationId, status: { not: "VOID" } } }));
  // one row per payment, however many times it reached this invoice
  const payments = [...new Map(allocations.map((a) => [a.payment.id, a.payment])).values()]
    .sort((x, y) => x.receivedAt.getTime() - y.receivedAt.getTime())
    .map((p) => ({
      id: p.id,
      method: p.method,
      reference: p.reference,
      receivedAt: p.receivedAt.toISOString().slice(0, 10),
      amount: round2(sum(allocations.filter((a) => a.payment.id === p.id).map((a) => a.amount.toString()))).toFixed(2),
      voided: !!p.voidedAt,
      voidReason: p.voidReason,
      receipt: receiptDto(p.receiptAsset),
    }));
  return {
    open: open ? invoiceOpenAmount(i.total.toString(), i.paidAmount.toString()).toFixed(2) : "0.00",
    payments,
    locksPortal: locks.length > 0,
    canReinvoice,
    portalClosed,
    requestedToday: requested > 0,
    canRequest: open && !!i.project && !portalClosed && requested === 0,
    credit: open ? await clientCredit(i.clientId) : "0.00",
    id: i.id,
    number: i.number,
    status: i.status,
    client: i.client,
    quotation: i.quotation,
    project: i.project,
    issueDate: i.issueDate ? dateOnly(i.issueDate) : null,
    dueDate: i.dueDate ? dateOnly(i.dueDate) : null,
    billTo: i.billToNameSnapshot
      ? { name: i.billToNameSnapshot, phone: i.billToPhoneSnapshot, address: i.billToAddressSnapshot }
      : null,
    subtotal: i.subtotal.toFixed(2),
    discount: i.discount.toFixed(2),
    total: i.total.toFixed(2),
    paidAmount: i.paidAmount.toFixed(2),
    voidReason: i.voidReason,
    lines: i.lines.map((l) => ({
      id: l.id,
      description: l.description,
      qty: l.qty.toString(),
      unitPrice: l.unitPrice.toFixed(4),
      lineTotal: l.lineTotal.toFixed(2),
    })),
  };
}
export type InvoiceDto = NonNullable<Awaited<ReturnType<typeof getInvoice>>>;

// ───────── phase 7 ─────────

const receiptSelect = { select: { id: true, mime: true, fileName: true } } as const;
const receiptDto = (m: { id: string; mime: string; fileName: string | null } | null) =>
  m ? { id: m.id, image: m.mime.startsWith("image/"), name: m.fileName } : null;
export type ReceiptDto = NonNullable<ReturnType<typeof receiptDto>>;

/** The client's money no invoice has used yet. */
async function clientCredit(clientId: string) {
  const payments = await db.clientPayment.findMany({
    where: { clientId, voidedAt: null },
    select: { amount: true, allocations: { select: { amount: true } } },
  });
  return round2(
    sum(
      payments.map((p) => invoiceOpenAmount(p.amount.toString(), sum(p.allocations.map((a) => a.amount.toString())))),
    ),
  ).toFixed(2);
}

/** Payments (newest first) with what was allocated and the credit left. */
export async function listPayments(ctx: Ctx, f: { clientId?: string } = {}) {
  assertCan(ctx, "finance.view");
  const of = f.clientId ? { clientId: f.clientId } : {};
  // the newest ones, and however old, every payment with money still unused (it has to be reachable to be applied)
  const newest = await db.clientPayment.findMany({
    where: of,
    orderBy: { receivedAt: "desc" },
    take: 200,
    select: { id: true },
  });
  const unused = await db.$queryRaw<{ id: string }[]>`
    SELECT p."id" FROM "ClientPayment" p LEFT JOIN "PaymentAllocation" a ON a."paymentId" = p."id"
    WHERE p."voidedAt" IS NULL AND (${f.clientId ?? null}::text IS NULL OR p."clientId" = ${f.clientId ?? null})
    GROUP BY p."id" HAVING p."amount" > COALESCE(SUM(a."amount"), 0)`;
  const rows = await db.clientPayment.findMany({
    where: { id: { in: [...newest, ...unused].map((p) => p.id) } },
    orderBy: { receivedAt: "desc" },
    select: {
      id: true,
      amount: true,
      method: true,
      reference: true,
      receivedAt: true,
      voidedAt: true,
      voidReason: true,
      receiptAsset: receiptSelect,
      client: { select: { id: true, name: true } },
      allocations: { select: { amount: true, invoice: { select: { id: true, number: true } } } },
    },
  });
  return rows.map((p) => {
    const allocated = round2(sum(p.allocations.map((a) => a.amount.toString())));
    return {
      id: p.id,
      client: p.client,
      amount: p.amount.toFixed(2),
      method: p.method,
      reference: p.reference,
      receivedAt: p.receivedAt.toISOString().slice(0, 10),
      voided: !!p.voidedAt,
      voidReason: p.voidReason,
      receipt: receiptDto(p.receiptAsset),
      allocated: allocated.toFixed(2),
      credit: p.voidedAt ? "0.00" : invoiceOpenAmount(p.amount.toString(), allocated).toFixed(2),
      // a payment may reach the same invoice twice (credit allocated later): one entry per invoice
      invoices: [...new Map(p.allocations.map((a) => [a.invoice.id, a.invoice])).values()].map((inv) => ({
        id: inv.id,
        number: inv.number,
        amount: round2(
          sum(p.allocations.filter((a) => a.invoice.id === inv.id).map((a) => a.amount.toString())),
        ).toFixed(2),
      })),
    };
  });
}

/**
 * Any client can pay, with or without an open invoice (what no invoice takes stays as credit): the payment dialog's
 * search, Arabic-tolerant, with what each one still owes.
 */
export async function searchPaymentClients(ctx: Ctx, q: string) {
  assertCan(ctx, "finance.manage");
  const text = q.trim();
  const rows = await db.client.findMany({
    where: text ? { id: { in: await idsMatching("Client", text) } } : {},
    orderBy: { name: "asc" },
    take: 20,
    select: {
      id: true,
      name: true,
      code: true,
      invoices: { where: { status: { in: ["ISSUED", "PARTIALLY_PAID"] } }, select: { total: true, paidAmount: true } },
    },
  });
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    code: c.code,
    open: round2(sum(c.invoices.map((i) => invoiceOpenAmount(i.total.toString(), i.paidAmount.toString())))).toFixed(2),
  }));
}

/** One client's open invoices in the order money would be applied, and the credit they already have. */
export async function clientMoney(ctx: Ctx, clientId: string) {
  assertCan(ctx, "finance.view");
  const rows = await db.invoice.findMany({
    where: { clientId, status: { in: ["ISSUED", "PARTIALLY_PAID"] } },
    select: {
      id: true,
      number: true,
      total: true,
      paidAmount: true,
      dueDate: true,
      issueDate: true,
      project: { select: { name: true } },
    },
  });
  const locks = await db.portalLock.findMany({
    where: { invoiceId: { in: rows.map((r) => r.id) }, releasedAt: null },
    select: { invoiceId: true },
  });
  const shown = new Set(locks.map((l) => l.invoiceId));
  const invoices = allocationOrder(rows, shown).map((r) => ({
    id: r.id,
    number: r.number,
    project: r.project?.name ?? null,
    dueDate: r.dueDate ? dateOnly(r.dueDate) : null,
    open: invoiceOpenAmount(r.total.toString(), r.paidAmount.toString()).toFixed(2),
    locked: shown.has(r.id),
  }));
  return {
    invoices,
    open: round2(sum(invoices.map((i) => i.open))).toFixed(2),
    credit: await clientCredit(clientId),
  };
}

/** Open suggestions and active locks (the lock screen), with each project's open invoices. */
export async function lockBoard(ctx: Ctx) {
  assertCan(ctx, "finance.view");
  const suggestions = await db.lockSuggestion.findMany({
    where: { status: "OPEN" },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      rule: true,
      detail: true,
      createdAt: true,
      invoiceId: true,
      project: { select: { id: true, name: true, code: true } },
    },
  });
  const locks = await db.portalLock.findMany({
    where: { releasedAt: null },
    orderBy: { lockedAt: "desc" },
    select: {
      id: true,
      rule: true,
      lockedAt: true,
      overrideUntil: true,
      message: true,
      project: { select: { id: true, name: true, code: true } },
      invoice: { select: { number: true, total: true, paidAmount: true } },
    },
  });
  const projectIds = [...new Set(suggestions.map((s) => s.project.id))];
  const open = await db.invoice.findMany({
    where: { projectId: { in: projectIds }, status: { in: ["ISSUED", "PARTIALLY_PAID"] } },
    orderBy: { dueDate: "asc" },
    select: { id: true, number: true, total: true, paidAmount: true, projectId: true },
  });
  return {
    suggestions: suggestions.map((s) => ({
      ...s,
      createdAt: s.createdAt.toISOString(),
      detail: s.detail as Record<string, string | number | null>,
      invoices: open
        .filter((i) => i.projectId === s.project.id)
        .map((i) => ({
          id: i.id,
          number: i.number,
          open: invoiceOpenAmount(i.total.toString(), i.paidAmount.toString()).toFixed(2),
        })),
    })),
    locks: locks.map((l) => ({
      id: l.id,
      rule: l.rule,
      lockedAt: l.lockedAt.toISOString(),
      overrideUntil: l.overrideUntil?.toISOString() ?? null,
      message: l.message,
      project: l.project,
      invoiceNumber: l.invoice?.number ?? null,
      open: l.invoice
        ? invoiceOpenAmount(l.invoice.total.toString(), l.invoice.paidAmount.toString()).toFixed(2)
        : null,
    })),
  };
}

/** A project's finance tab: position and its trend, the payment plan against the contract, invoices and the lock. */
export async function projectFinance(ctx: Ctx, projectId: string) {
  assertCan(ctx, "finance.view");
  const [project, milestones, invoices, lock] = await Promise.all([
    db.project.findUniqueOrThrow({
      where: { id: projectId },
      select: {
        status: true,
        name: true,
        code: true,
        acceptedVersion: { select: { grandTotal: true } },
        changeOrders: { where: { status: "APPROVED" }, select: { total: true } },
      },
    }),
    db.paymentMilestone.findMany({
      where: { projectId },
      orderBy: { sortOrder: "asc" },
      select: {
        id: true,
        label: true,
        amount: true,
        percent: true,
        dueDate: true,
        invoices: { orderBy: { createdAt: "desc" }, select: { id: true, number: true, status: true } },
      },
    }),
    db.invoice.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        number: true,
        status: true,
        total: true,
        paidAmount: true,
        dueDate: true,
        issueDate: true,
        portalLocks: { where: { releasedAt: null }, select: { id: true }, take: 1 },
      },
    }),
    db.portalLock.findFirst({
      where: { projectId, releasedAt: null },
      select: { id: true, lockedAt: true, overrideUntil: true },
    }),
  ]);
  const pos = await projectPosition(projectId);
  // the contract: the accepted estimate with the approved change orders (which may take away)
  const contract = project.acceptedVersion
    ? round2(
        sum([project.acceptedVersion.grandTotal.toString(), ...project.changeOrders.map((c) => c.total.toString())]),
      )
    : null;
  const planTotal = round2(sum(milestones.map((m) => m.amount.toString())));
  return {
    name: project.name,
    code: project.code,
    cancelled: project.status === "CANCELLED",
    position: { collected: pos.collected.toFixed(2), spent: pos.spent.toFixed(2), position: pos.position.toFixed(2) },
    trend: await positionTrend(projectId),
    locked: !!lock,
    overrideUntil: lock?.overrideUntil?.toISOString() ?? null,
    contract: contract?.toFixed(2) ?? null,
    planTotal: planTotal.toFixed(2),
    planDiff: contract ? moneyDiff(planTotal, contract).toFixed(2) : null,
    milestones: milestones.map((m) => ({
      id: m.id,
      label: m.label,
      amount: m.amount.toFixed(2),
      dueDate: m.dueDate?.toISOString().slice(0, 10) ?? null,
      invoice: m.invoices.find((i) => i.status !== "VOID") ?? null,
      hasHistory: m.invoices.length > 0,
    })),
    invoices: invoices.map((i) => ({
      id: i.id,
      number: i.number,
      status: i.status,
      total: i.total.toFixed(2),
      open: invoiceOpenAmount(i.total.toString(), i.paidAmount.toString()).toFixed(2),
      dueDate: i.dueDate?.toISOString().slice(0, 10) ?? null,
      locksPortal: i.portalLocks.length > 0,
    })),
  };
}
