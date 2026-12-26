/** Quotation and services reads (staff: quotation.manage [O, M, A]). Clients use dto.portal.ts (phase 7). */
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { idsMatching } from "@/lib/arabic-search";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { dateOnly } from "@/lib/time";
import type { QuotationListFilter } from "./schema";
import { displayStatus, type DisplayStatus } from "./status";

export const PAGE_SIZE = 30;

export async function listServices(ctx: Ctx, opts: { includeArchived?: boolean } = {}) {
  assertCan(ctx, "quotation.manage");
  const rows = await db.service.findMany({
    where: opts.includeArchived ? {} : { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { nameAr: "asc" }],
  });
  return rows.map((s) => ({ ...s, defaultPrice: s.defaultPrice.toFixed(2), updatedAt: s.updatedAt.toISOString() }));
}

/** Filtering by what the chip shows: paid and part paid are the invoice's status, a discarded draft only on request. */
function statusWhere(status: DisplayStatus | undefined): Prisma.QuotationWhereInput {
  const invoice = (...s: ("PAID" | "PARTIALLY_PAID")[]) => ({ status: { in: s } });
  if (!status) return { status: { not: "CANCELLED" } };
  if (status === "PAID") return { status: "INVOICED", invoices: { some: invoice("PAID") } };
  if (status === "PARTIAL")
    return { status: "INVOICED", invoices: { some: invoice("PARTIALLY_PAID"), none: invoice("PAID") } };
  if (status === "INVOICED") return { status, invoices: { none: invoice("PAID", "PARTIALLY_PAID") } };
  return { status };
}

export async function listQuotations(ctx: Ctx, f: QuotationListFilter) {
  assertCan(ctx, "quotation.manage");
  // each word must be in the number or the client, whatever the Arabic spelling or digits
  const words = f.q?.split(/\s+/).filter(Boolean).slice(0, 8) ?? [];
  const search = await Promise.all(
    words.map(async (w) => ({
      OR: [{ id: { in: await idsMatching("Quotation", w) } }, { clientId: { in: await idsMatching("Client", w) } }],
    })),
  );
  const where: Prisma.QuotationWhereInput = {
    ...statusWhere(f.status),
    ...(f.clientId ? { clientId: f.clientId } : {}),
    ...(search.length ? { AND: search } : {}),
  };
  const [total, rows] = await Promise.all([
    db.quotation.count({ where }),
    db.quotation.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (f.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        number: true,
        status: true,
        total: true,
        createdAt: true,
        validUntil: true,
        client: { select: { id: true, name: true } },
        invoices: { where: { status: { not: "VOID" } }, select: { id: true, number: true, status: true } },
      },
    }),
  ]);
  return {
    total,
    pageSize: PAGE_SIZE,
    rows: rows.map((q) => ({
      id: q.id,
      number: q.number,
      status: displayStatus(q.status, q.invoices),
      invoice: q.invoices[0] ? { id: q.invoices[0].id, number: q.invoices[0].number } : null,
      total: q.total.toFixed(2),
      createdAt: q.createdAt.toISOString(),
      validUntil: q.validUntil ? dateOnly(q.validUntil) : null,
      client: q.client,
    })),
  };
}

export async function getQuotation(ctx: Ctx, id: string) {
  assertCan(ctx, "quotation.manage");
  const q = await db.quotation.findUnique({
    where: { id },
    include: {
      client: { select: { id: true, name: true, code: true, phone: true } },
      lines: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
      invoices: { select: { id: true, number: true, status: true, total: true } },
      replacedBy: { select: { id: true, number: true } },
      versionOf: {
        select: { id: true, number: true, status: true, replacedBy: { select: { id: true, number: true } } },
      },
      visit: { select: { id: true, scheduledAt: true } },
    },
  });
  if (!q) return null;
  return {
    id: q.id,
    number: q.number,
    status: q.status,
    displayStatus: displayStatus(q.status, q.invoices),
    client: q.client,
    versionOf: q.versionOf,
    validUntil: q.validUntil ? dateOnly(q.validUntil) : null,
    terms: q.terms,
    discount: q.discount.toFixed(2),
    discountReason: q.discountReason,
    subtotal: q.subtotal.toFixed(2),
    total: q.total.toFixed(2),
    editRevision: q.editRevision,
    sentAt: q.sentAt?.toISOString() ?? null,
    acceptedAt: q.acceptedAt?.toISOString() ?? null,
    rejectedAt: q.rejectedAt?.toISOString() ?? null,
    rejectReason: q.rejectReason,
    replacedBy: q.replacedBy,
    visit: q.visit ? { id: q.visit.id, scheduledAt: q.visit.scheduledAt.toISOString() } : null,
    invoices: q.invoices.map((i) => ({ ...i, total: i.total.toFixed(2) })),
    lines: q.lines.map((l) => ({
      id: l.id,
      serviceId: l.serviceId,
      description: l.description,
      basis: l.basisSnapshot,
      qty: l.qty.toString(),
      unitPrice: l.unitPrice.toFixed(4),
      lineTotal: l.lineTotal.toFixed(2),
    })),
  };
}
export type QuotationDto = NonNullable<Awaited<ReturnType<typeof getQuotation>>>;
