/**
 * Reads of supplier bills, receipts without a bill and contractor payments across sites (finance.view). Field roles
 * never get any of it: `billedReceipts`, the only read a store screen calls, answers nobody without finance.view.
 */
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { assertCan, can, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { NotFound } from "@/lib/errors";
import { moneyDiff, sum } from "@/lib/money";
import { ledgerRows } from "../core";
import { takenBackByReceipt } from "../valuation";
import { addDays, asDbDate, cairoTimeToUtc, dateOnly, workDateOf } from "@/lib/time";

export const PAGE_SIZE = 30;

export interface Filters {
  supplierId?: string;
  projectId?: string;
  /** "YYYY-MM" (Cairo). */
  month?: string;
  page?: number;
}

const isMonth = (m: string | undefined): m is string => !!m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
/** The first day of the month and of the one after it. */
const monthDays = (m: string) => [`${m}-01`, `${addDays(`${m}-28`, 4).slice(0, 7)}-01`] as const;
const monthInstants = (m: string) => {
  const [from, to] = monthDays(m);
  return { gte: cairoTimeToUtc(from, "00:00"), lt: cairoTimeToUtc(to, "00:00") };
};
const skip = (page: number | undefined) => ({
  skip: (Math.max(1, page ?? 1) - 1) * PAGE_SIZE,
  take: PAGE_SIZE,
});

const siteSelect = { select: { id: true, code: true, name: true } } as const;

// ───────────────────────── receipts without a bill, returns without a credit note ─────────────────────────

const waitingWhere = (type: "RECEIPT" | "RETURN_TO_SUPPLIER", f: Filters): Prisma.StockMovementWhereInput => ({
  type,
  status: "POSTED",
  clientSupplied: false,
  supplierId: f.supplierId ? f.supplierId : { not: null },
  reversedBy: { is: null },
  billLines: { none: { voidedAt: null } },
  store: { project: { status: { not: "CANCELLED" }, ...(f.projectId ? { id: f.projectId } : {}) } },
  ...(isMonth(f.month) ? { occurredAt: monthInstants(f.month) } : {}),
});

const receiptSelect = {
  id: true,
  qty: true,
  totalCost: true,
  occurredAt: true,
  unit: { select: { nameAr: true } },
  material: { select: { nameAr: true, baseUnit: { select: { nameAr: true } } } },
  supplier: { select: { id: true, name: true } },
  store: { select: { project: siteSelect } },
} satisfies Prisma.StockMovementSelect;

const receiptRow = (m: Prisma.StockMovementGetPayload<{ select: typeof receiptSelect }>) => ({
  id: m.id,
  material: m.material.nameAr,
  qty: m.qty.toFixed(3),
  unit: m.unit.nameAr,
  supplier: m.supplier!,
  site: m.store.project!,
  date: workDateOf(m.occurredAt),
  /** What the receipt was posted at ("0.00" without a price). */
  cost: m.totalCost?.toFixed(2) ?? "0.00",
});
export type ReceiptRow = ReturnType<typeof receiptRow>;

async function waiting(ctx: Ctx, type: "RECEIPT" | "RETURN_TO_SUPPLIER", f: Filters) {
  assertCan(ctx, "finance.view");
  const where = waitingWhere(type, f);
  const [rows, total] = await Promise.all([
    db.stockMovement.findMany({
      where,
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      ...skip(f.page),
      select: receiptSelect,
    }),
    db.stockMovement.count({ where }),
  ]);
  return { total, pageSize: PAGE_SIZE, rows: rows.map(receiptRow) };
}

export const unbilledReceipts = (ctx: Ctx, f: Filters) => waiting(ctx, "RECEIPT", f);
/** Goods a supplier took back that no credit note covers yet. */
export const uncreditedReturns = (ctx: Ctx, f: Filters) => waiting(ctx, "RETURN_TO_SUPPLIER", f);

/** Everything of one supplier a new credit note can pick from, oldest first. */
export async function supplierReturns(ctx: Ctx, supplierId: string): Promise<SupplierReceipt[]> {
  assertCan(ctx, "finance.view");
  const rows = await db.stockMovement.findMany({
    where: waitingWhere("RETURN_TO_SUPPLIER", { supplierId }),
    orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
    take: 500,
    select: receiptSelect,
  });
  return rows.map((r) => ({ ...receiptRow(r), baseUnit: r.material.baseUnit.nameAr, takenBack: [] }));
}

/** Everything of one supplier a new bill can pick from, oldest first. */
export async function supplierReceipts(ctx: Ctx, supplierId: string) {
  assertCan(ctx, "finance.view");
  const rows = await db.stockMovement.findMany({
    where: waitingWhere("RECEIPT", { supplierId }),
    orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
    take: 500,
    select: { ...receiptSelect, storeId: true, materialId: true },
  });
  // only the few goods this supplier took something back of need their movements read
  const returns = await db.stockMovement.findMany({
    where: { type: "RETURN_TO_SUPPLIER", status: "POSTED", supplierId, reversedBy: { is: null } },
    distinct: ["storeId", "materialId"],
    select: { storeId: true, materialId: true },
  });
  const back = new Map(
    (
      await Promise.all(
        returns
          .filter((x) => rows.some((r) => r.storeId === x.storeId && r.materialId === x.materialId))
          .map(async (x) => [...takenBackByReceipt(await ledgerRows(db, x.storeId, x.materialId))]),
      )
    ).flat(),
  );
  return rows.map((r) => ({
    ...receiptRow(r),
    baseUnit: r.material.baseUnit.nameAr,
    /** What the supplier took back of it (base units) and what that took off the site's cost, by day. */
    takenBack: (back.get(r.id) ?? []).map((p) => ({ day: p.day, qty: p.qty.toFixed(3), cost: p.cost.toFixed(2) })),
  }));
}
export type SupplierReceipt = Awaited<ReturnType<typeof supplierReceipts>>[number];

// ───────────────────────── bills ─────────────────────────

export async function listBills(ctx: Ctx, f: Filters) {
  assertCan(ctx, "finance.view");
  const where: Prisma.PurchaseInvoiceWhereInput = {
    ...(f.supplierId ? { supplierId: f.supplierId } : {}),
    ...(f.projectId ? { lines: { some: { movement: { store: { projectId: f.projectId } } } } } : {}),
    ...(isMonth(f.month)
      ? { date: { gte: asDbDate(monthDays(f.month)[0]), lt: asDbDate(monthDays(f.month)[1]) } }
      : {}),
  };
  const [rows, total] = await Promise.all([
    db.purchaseInvoice.findMany({
      where,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      ...skip(f.page),
      select: {
        id: true,
        credit: true,
        number: true,
        date: true,
        total: true,
        assetId: true,
        voidedAt: true,
        supplier: { select: { id: true, name: true } },
        lines: {
          select: { amount: true, movement: { select: { store: { select: { project: siteSelect } } } } },
        },
      },
    }),
    db.purchaseInvoice.count({ where }),
  ]);
  return {
    total,
    pageSize: PAGE_SIZE,
    rows: rows.map((b) => ({
      id: b.id,
      credit: b.credit,
      number: b.number,
      date: dateOnly(b.date),
      supplier: b.supplier,
      total: b.total.toFixed(2),
      distributed: sum(b.lines.map((l) => l.amount)).toFixed(2),
      sites: [...new Map(b.lines.map((l) => [l.movement.store.project!.id, l.movement.store.project!])).values()],
      assetId: b.assetId,
      voided: !!b.voidedAt,
    })),
  };
}
export type BillRow = Awaited<ReturnType<typeof listBills>>["rows"][number];

export async function billDetail(ctx: Ctx, billId: string) {
  assertCan(ctx, "finance.view");
  const b = await db.purchaseInvoice.findUnique({
    where: { id: billId },
    select: {
      id: true,
      credit: true,
      number: true,
      date: true,
      total: true,
      note: true,
      assetId: true,
      voidedAt: true,
      voidReason: true,
      voidedById: true,
      createdById: true,
      createdAt: true,
      supplier: { select: { id: true, name: true } },
      lines: {
        orderBy: [{ movement: { occurredAt: "asc" } }, { id: "asc" }],
        select: {
          id: true,
          amount: true,
          costBefore: true,
          returnedQty: true,
          returnedCost: true,
          adjustment: true,
          stockValueDelta: true,
          movement: { select: receiptSelect },
        },
      },
    },
  });
  if (!b) throw NotFound("الفاتورة");
  const users = await db.user.findMany({
    where: { id: { in: [b.createdById, b.voidedById].filter((x): x is string => !!x) } },
    select: { id: true, name: true },
  });
  const nameOf = (id: string | null) => users.find((u) => u.id === id)?.name ?? null;
  const distributed = sum(b.lines.map((l) => l.amount));
  const bySite = new Map<string, typeof b.lines>();
  for (const l of b.lines) {
    const id = l.movement.store.project!.id;
    bySite.set(id, [...(bySite.get(id) ?? []), l]);
  }
  return {
    id: b.id,
    credit: b.credit,
    number: b.number,
    date: dateOnly(b.date),
    supplier: b.supplier,
    total: b.total.toFixed(2),
    distributed: distributed.toFixed(2),
    remaining: moneyDiff(b.total, distributed).toFixed(2),
    note: b.note,
    assetId: b.assetId,
    createdBy: nameOf(b.createdById),
    createdAt: b.createdAt.toISOString(),
    voided: b.voidedAt ? { at: b.voidedAt.toISOString(), reason: b.voidReason, by: nameOf(b.voidedById) } : null,
    lines: b.lines.map((l) => ({
      ...receiptRow(l.movement),
      lineId: l.id,
      amount: l.amount.toFixed(2),
      /** What the paper is compared with: the receipt (or the return) as posted, less a return an old bill was net of. */
      costBefore: moneyDiff(l.costBefore, l.returnedCost).toFixed(2),
      returned: l.returnedQty.gt(0)
        ? { qty: l.returnedQty.toFixed(3), unit: l.movement.material.baseUnit.nameAr }
        : null,
      adjustment: l.adjustment.toFixed(2),
      stockValueDelta: l.stockValueDelta.toFixed(2),
    })),
    /** What the bill does to each site's cost and to its store's value (a void bill: what it did). */
    effects: [...bySite].map(([projectId, lines]) => ({
      projectId,
      site: lines[0]!.movement.store.project!,
      amount: sum(lines.map((l) => l.adjustment)).toFixed(2),
      store: sum(lines.map((l) => l.stockValueDelta)).toFixed(2),
    })),
  };
}
export type BillDetail = Awaited<ReturnType<typeof billDetail>>;

/** For the store history: the live bill (or credit note) of each of these movements, for who sees costs. */
export async function billedReceipts(ctx: Ctx, movementIds: string[]) {
  if (!can(ctx, "finance.view") || movementIds.length === 0)
    return new Map<string, { id: string; credit: boolean; number: string | null; cost: string }>();
  const lines = await db.purchaseInvoiceLine.findMany({
    where: { movementId: { in: movementIds }, voidedAt: null },
    select: { movementId: true, amount: true, invoice: { select: { id: true, credit: true, number: true } } },
  });
  return new Map(lines.map((l) => [l.movementId, { ...l.invoice, cost: l.amount.toFixed(2) }]));
}

// ───────────────────────── filter choices ─────────────────────────

/** Suppliers, sites and months to filter by (bills, receipts and, for payments, their own). */
export async function billFilterOptions(ctx: Ctx) {
  assertCan(ctx, "finance.view");
  const [suppliers, sites, months] = await Promise.all([
    db.supplier.findMany({
      where: { OR: [{ purchaseInvoices: { some: {} } }, { stockMovements: { some: { type: "RECEIPT" } } }] },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    db.project.findMany({
      where: { stores: { some: { movements: { some: { type: "RECEIPT" } } } } },
      orderBy: { code: "desc" },
      select: { id: true, code: true, name: true },
    }),
    db.$queryRaw<{ m: string }[]>`
      SELECT to_char("date", 'YYYY-MM') AS m FROM "PurchaseInvoice"
      UNION
      SELECT to_char("occurredAt" AT TIME ZONE 'Africa/Cairo', 'YYYY-MM') FROM "StockMovement" WHERE "type" = 'RECEIPT'
      ORDER BY m DESC`,
  ]);
  return { suppliers, sites, months: months.map((x) => x.m) };
}

/** A new bill may name any supplier, archived ones too (their old deliveries still get billed). */
export async function billSuppliers(ctx: Ctx) {
  assertCan(ctx, "finance.view");
  return db.supplier.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }], select: { id: true, name: true } });
}

// ───────────────────────── contractor payments ─────────────────────────

export async function contractorPayments(
  ctx: Ctx,
  f: { month?: string; contractorId?: string; projectId?: string; page?: number },
) {
  assertCan(ctx, "finance.view");
  const where: Prisma.ContractorPaymentWhereInput = {
    ...(f.contractorId ? { contractorId: f.contractorId } : {}),
    ...(f.projectId ? { projectId: f.projectId } : {}),
    ...(isMonth(f.month) ? { paidAt: monthInstants(f.month) } : {}),
  };
  const [rows, total, live] = await Promise.all([
    db.contractorPayment.findMany({
      where,
      orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
      ...skip(f.page),
      select: {
        id: true,
        amount: true,
        method: true,
        paidAt: true,
        note: true,
        receiptAssetId: true,
        voidedAt: true,
        voidReason: true,
        contractor: { select: { id: true, name: true } },
        project: siteSelect,
      },
    }),
    db.contractorPayment.count({ where }),
    db.contractorPayment.aggregate({ where: { ...where, voidedAt: null }, _sum: { amount: true } }),
  ]);
  return {
    total,
    pageSize: PAGE_SIZE,
    /** Of everything the filters match, void payments left out. */
    sum: live._sum.amount?.toFixed(2) ?? "0.00",
    rows: rows.map((p) => ({
      id: p.id,
      date: workDateOf(p.paidAt),
      contractor: p.contractor,
      site: p.project,
      amount: p.amount.toFixed(2),
      method: p.method,
      note: p.note,
      receiptAssetId: p.receiptAssetId,
      voided: !!p.voidedAt,
      voidReason: p.voidReason,
    })),
  };
}

export async function paymentFilterOptions(ctx: Ctx) {
  assertCan(ctx, "finance.view");
  const [contractors, sites, months] = await Promise.all([
    db.contractor.findMany({
      where: { payments: { some: {} } },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    db.project.findMany({
      where: { contractorPayments: { some: {} } },
      orderBy: { code: "desc" },
      select: { id: true, code: true, name: true },
    }),
    db.$queryRaw<{ m: string }[]>`
      SELECT DISTINCT to_char("paidAt" AT TIME ZONE 'Africa/Cairo', 'YYYY-MM') AS m FROM "ContractorPayment"
      ORDER BY m DESC`,
  ]);
  return { contractors, sites, months: months.map((x) => x.m) };
}
