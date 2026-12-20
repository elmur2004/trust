/** Invoice reads for staff (finance.view [O, M, A]). Clients get invoice.viewOwn through the portal (phase 7). */
import "server-only";
import type { InvoiceStatus, Prisma } from "@/generated/prisma/client";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { D, invoiceOpenAmount, round2, sum } from "@/lib/money";
import { dateOnly } from "@/lib/time";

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
  return {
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

/** Payments (newest first) with what was allocated and the credit left. */
export async function listPayments(ctx: Ctx, f: { clientId?: string } = {}) {
  assertCan(ctx, "finance.view");
  const rows = await db.clientPayment.findMany({
    where: f.clientId ? { clientId: f.clientId } : {},
    orderBy: { receivedAt: "desc" },
    take: 200,
    select: {
      id: true,
      amount: true,
      method: true,
      reference: true,
      receivedAt: true,
      voidedAt: true,
      voidReason: true,
      receiptAssetId: true,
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
      receiptAssetId: p.receiptAssetId,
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

/** Clients with open invoices (the payment dialog). */
export async function clientsWithOpenInvoices(ctx: Ctx) {
  assertCan(ctx, "finance.view");
  const rows = await db.client.findMany({
    where: { invoices: { some: { status: { in: ["ISSUED", "PARTIALLY_PAID"] } } } },
    select: {
      id: true,
      name: true,
      invoices: { where: { status: { in: ["ISSUED", "PARTIALLY_PAID"] } }, select: { total: true, paidAmount: true } },
    },
    orderBy: { name: "asc" },
  });
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    open: round2(sum(c.invoices.map((i) => invoiceOpenAmount(i.total.toString(), i.paidAmount.toString())))).toFixed(2),
  }));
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

/** A project's finance tab: position, milestones (with their live invoice) and invoices. */
export async function projectFinance(ctx: Ctx, projectId: string) {
  assertCan(ctx, "finance.view");
  const [milestones, invoices, lock] = await Promise.all([
    db.paymentMilestone.findMany({
      where: { projectId },
      orderBy: { sortOrder: "asc" },
      select: {
        id: true,
        label: true,
        amount: true,
        percent: true,
        dueDate: true,
        invoices: { where: { status: { not: "VOID" } }, select: { id: true, number: true, status: true } },
      },
    }),
    db.invoice.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
      select: { id: true, number: true, status: true, total: true, paidAmount: true, dueDate: true, issueDate: true },
    }),
    db.portalLock.findFirst({ where: { projectId, releasedAt: null }, select: { id: true, overrideUntil: true } }),
  ]);
  const { projectPosition } = await import("./position");
  const pos = await projectPosition(projectId);
  return {
    position: { collected: pos.collected.toFixed(2), spent: pos.spent.toFixed(2), position: pos.position.toFixed(2) },
    locked: !!lock,
    milestones: milestones.map((m) => ({
      id: m.id,
      label: m.label,
      amount: m.amount.toFixed(2),
      dueDate: m.dueDate?.toISOString().slice(0, 10) ?? null,
      invoice: m.invoices[0] ?? null,
    })),
    invoices: invoices.map((i) => ({
      id: i.id,
      number: i.number,
      status: i.status,
      total: i.total.toFixed(2),
      open: invoiceOpenAmount(i.total.toString(), i.paidAmount.toString()).toFixed(2),
      dueDate: i.dueDate?.toISOString().slice(0, 10) ?? null,
    })),
  };
}
