/**
 * The cross-site lists of /inventory (inventory.view: owner, manager, storekeeper): purchase requests, transfers and
 * over-plan variances, newest first, with a status filter and counts. Costs only for finance.view.
 */
import "server-only";
import { assertCan, can, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

export const PAGE_SIZE = 50;

const REQUEST_WHERE = {
  waiting: { status: "PENDING", decisionNote: null },
  returned: { status: "PENDING", decisionNote: { not: null } },
  approved: { status: "APPROVED" },
  rejected: { status: "REJECTED" },
  cancelled: { status: "CANCELLED" },
  all: {},
} as const;
const TRANSFER_WHERE = {
  waiting: { type: "TRANSFER_IN", status: "PENDING_APPROVAL" },
  received: { type: "TRANSFER_IN", status: "POSTED" },
  rejected: { type: "TRANSFER_IN", status: "REJECTED" },
  all: { type: "TRANSFER_IN" },
} as const;
const VARIANCE_WHERE = {
  waiting: { status: "PENDING" },
  approved: { status: "APPROVED" },
  rejected: { status: "REJECTED" },
  cancelled: { status: "CANCELLED" },
  all: {},
} as const;

export type RequestState = keyof typeof REQUEST_WHERE;
export type TransferState = keyof typeof TRANSFER_WHERE;
export type VarianceState = keyof typeof VARIANCE_WHERE;
/** The filters each list offers, in the order shown. */
export const STATES = {
  stores: ["all", "waiting"],
  requests: Object.keys(REQUEST_WHERE) as RequestState[],
  transfers: Object.keys(TRANSFER_WHERE) as TransferState[],
  variances: Object.keys(VARIANCE_WHERE) as VarianceState[],
};

const PROJECT = { select: { id: true, code: true, name: true, status: true } } as const;

async function countEach<K extends string>(wheres: Record<K, object>, count: (where: never) => PromiseLike<number>) {
  const keys = Object.keys(wheres) as K[];
  const n = await Promise.all(keys.map((k) => count(wheres[k] as never)));
  return Object.fromEntries(keys.map((k, i) => [k, n[i]!])) as Record<K, number>;
}

export async function inventoryCounts(ctx: Ctx) {
  assertCan(ctx, "inventory.view");
  const [requests, transfers, variances] = await Promise.all([
    countEach(REQUEST_WHERE, (where) => db.purchaseRequest.count({ where })),
    countEach(TRANSFER_WHERE, (where) => db.stockMovement.count({ where })),
    countEach(VARIANCE_WHERE, (where) => db.varianceRequest.count({ where })),
  ]);
  return { requests, transfers, variances };
}

const window = (page: number | undefined) => ({ skip: (Math.max(1, page ?? 1) - 1) * PAGE_SIZE, take: PAGE_SIZE });

export async function inventoryRequests(ctx: Ctx, f: { status: RequestState; page?: number }) {
  assertCan(ctx, "inventory.view");
  const where = REQUEST_WHERE[f.status];
  const [rows, total] = await Promise.all([
    db.purchaseRequest.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...window(f.page),
      select: {
        id: true,
        status: true,
        decisionNote: true,
        neededBy: true,
        createdAt: true,
        createdById: true,
        project: PROJECT,
        lines: {
          orderBy: { id: "asc" },
          select: {
            qty: true,
            overPlan: true,
            unit: { select: { nameAr: true } },
            material: { select: { nameAr: true } },
          },
        },
      },
    }),
    db.purchaseRequest.count({ where }),
  ]);
  const users = await db.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.createdById))] } },
    select: { id: true, name: true },
  });
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  return {
    total,
    rows: rows.map((r) => ({
      id: r.id,
      project: r.project,
      state: (r.status === "PENDING" ? (r.decisionNote ? "returned" : "waiting") : r.status.toLowerCase()) as Exclude<
        RequestState,
        "all"
      >,
      createdAt: r.createdAt.toISOString(),
      neededBy: r.neededBy?.toISOString().slice(0, 10) ?? null,
      by: nameOf.get(r.createdById) ?? "",
      decisionNote: r.decisionNote,
      lines: r.lines.map((l) => ({
        material: l.material.nameAr,
        qty: l.qty.toFixed(3),
        unit: l.unit.nameAr,
        overPlan: l.overPlan,
      })),
    })),
  };
}

export async function inventoryTransfers(ctx: Ctx, f: { status: TransferState; page?: number }) {
  assertCan(ctx, "inventory.view");
  const where = TRANSFER_WHERE[f.status];
  const [rows, total] = await Promise.all([
    db.stockMovement.findMany({
      where,
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      ...window(f.page),
      select: {
        id: true,
        status: true,
        qty: true,
        occurredAt: true,
        unit: { select: { nameAr: true } },
        material: { select: { nameAr: true } },
        variance: { select: { id: true } },
        store: { select: { project: PROJECT } },
        counterpartMovement: { select: { store: { select: { project: PROJECT } } } },
      },
    }),
    db.stockMovement.count({ where }),
  ]);
  return {
    total,
    rows: rows.map((r) => ({
      id: r.id,
      from: r.counterpartMovement!.store.project!,
      to: r.store.project!,
      material: r.material.nameAr,
      qty: r.qty.toFixed(3),
      unit: r.unit.nameAr,
      status: r.status,
      /** Received over the plan: waiting for the manager, not for the site. */
      held: r.status === "PENDING_APPROVAL" && !!r.variance,
      occurredAt: r.occurredAt.toISOString(),
    })),
  };
}

export async function inventoryVariances(ctx: Ctx, f: { status: VarianceState; page?: number }) {
  assertCan(ctx, "inventory.view");
  const money = can(ctx, "finance.view");
  const where = VARIANCE_WHERE[f.status];
  const [rows, total] = await Promise.all([
    db.varianceRequest.findMany({
      where,
      orderBy: [{ movement: { occurredAt: "desc" } }, { id: "desc" }],
      ...window(f.page),
      select: {
        id: true,
        overQty: true,
        overCost: true,
        reason: true,
        status: true,
        decisionNote: true,
        movement: {
          select: {
            type: true,
            qty: true,
            reason: true,
            occurredAt: true,
            signatureAssetId: true,
            unit: { select: { nameAr: true } },
            material: { select: { nameAr: true, baseUnit: { select: { nameAr: true } } } },
            media: { select: { id: true }, orderBy: { createdAt: "asc" } },
            store: { select: { project: PROJECT } },
          },
        },
      },
    }),
    db.varianceRequest.count({ where }),
  ]);
  return {
    total,
    rows: rows.map((v) => ({
      id: v.id,
      project: v.movement.store.project!,
      material: v.movement.material.nameAr,
      type: v.movement.type,
      qty: v.movement.qty.toFixed(3),
      unit: v.movement.unit.nameAr,
      /** In the material's base unit. */
      overQty: v.overQty.toFixed(3),
      baseUnit: v.movement.material.baseUnit.nameAr,
      overCost: money ? (v.overCost?.toFixed(2) ?? null) : null,
      reason: v.reason,
      movementReason: v.movement.reason,
      status: v.status,
      decisionNote: v.decisionNote,
      photoIds: v.movement.media.map((m) => m.id),
      signatureId: v.movement.signatureAssetId,
      occurredAt: v.movement.occurredAt.toISOString(),
    })),
  };
}
