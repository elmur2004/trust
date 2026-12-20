/**
 * Scoped store reads. Field roles (SITE_ENGINEER scoped to member sites, STOREKEEPER all sites) get quantities only;
 * costs are included for finance.view roles (O, M, A).
 */
import "server-only";
import { assertCan, assertCanInProject, can, scopedStoreWhere, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { Forbidden, NotFound } from "@/lib/errors";
import { normalizeArabic } from "@/lib/arabic";
import { belowPercentOf, D, planPercent, planProgress, qtyBalance, ZERO } from "@/lib/money";
import { netReceived } from "./ledger";

export interface StoreSummary {
  storeId: string;
  projectId: string;
  name: string;
  isActive: boolean;
  materialsTracked: number;
}

async function storeFor(ctx: Ctx, projectId: string) {
  assertCanInProject(ctx, "stock.view", projectId);
  const store = await db.store.findFirst({
    where: { projectId, ...scopedStoreWhere(ctx) },
    select: { id: true, projectId: true, name: true, isActive: true, _count: { select: { balances: true } } },
  });
  if (!store || !store.projectId) throw ctx.projectIds ? Forbidden() : NotFound("المخزن");
  return store;
}

export async function storeSummaryForProject(ctx: Ctx, projectId: string): Promise<StoreSummary> {
  const store = await storeFor(ctx, projectId);
  return {
    storeId: store.id,
    projectId: store.projectId!,
    name: store.name,
    isActive: store.isActive,
    materialsTracked: store._count.balances,
  };
}

export type StoreFilter = "all" | "attention" | "over" | "notReceived" | "low";

export interface StoreRow {
  materialId: string;
  name: string;
  unit: string;
  planned: string | null;
  revised: string | null;
  received: string;
  issued: string;
  returned: string;
  onHand: string;
  remaining: string | null;
  variance: string | null;
  percent: string | null;
  inPlan: boolean;
  over: boolean;
  low: boolean;
  plannedUnitCost: string | null;
}

/** One row per material in the plan or the store: plan · received · issued · returned · on-hand · remaining · variance. */
export async function storeRows(ctx: Ctx, projectId: string, filter: StoreFilter = "all"): Promise<StoreRow[]> {
  const store = await storeFor(ctx, projectId);
  const money = can(ctx, "finance.view");
  const [plans, balances, approvedOver] = await Promise.all([
    db.stockPlan.findMany({
      where: { projectId },
      select: {
        id: true,
        materialId: true,
        plannedQty: true,
        revisedQty: true,
        plannedUnitCost: true,
        material: { select: { nameAr: true, baseUnit: { select: { nameAr: true } } } },
      },
    }),
    db.stockBalance.findMany({
      where: { storeId: store.id },
      include: { material: { select: { nameAr: true, baseUnit: { select: { nameAr: true } } } } },
    }),
    db.stockPlanRevision.groupBy({
      by: ["planId"],
      where: { plan: { projectId }, source: "VARIANCE" },
      _sum: { delta: true },
    }),
  ]);
  const approvedBy = new Map(approvedOver.map((r) => [r.planId, r._sum.delta ?? ZERO]));
  const byMaterial = new Map(balances.map((b) => [b.materialId, b]));
  const ids = new Set([...plans.map((p) => p.materialId), ...balances.map((b) => b.materialId)]);
  const planBy = new Map(plans.map((p) => [p.materialId, p]));
  const rows: StoreRow[] = [];
  for (const materialId of ids) {
    const p = planBy.get(materialId);
    const b = byMaterial.get(materialId);
    const material = p?.material ?? b!.material;
    const received = b ? netReceived(b) : ZERO;
    const onHand = b?.onHand ?? ZERO;
    const prog = p ? planProgress({ revisedQty: p.revisedQty, netReceived: received }) : null;
    // "over the estimate" is measured against the estimate and its change orders. An approved variance raises the
    // revised plan (so the same quantity is not asked about twice), but it is still a variance and stays visible.
    // (a change order can take the plan below what a variance added: the estimate then holds none of it, not less)
    const net = p ? qtyBalance([p.revisedQty], [approvedBy.get(p.id) ?? ZERO]) : ZERO;
    const agreed = net.isNegative() ? ZERO : net;
    const variance = p ? planProgress({ revisedQty: agreed, netReceived: received }).variance : null;
    const inPlan = !!p && !(p.plannedQty.isZero() && agreed.isZero());
    const over = variance ? variance.gt(0) : received.gt(0);
    const low = !!p && p.revisedQty.gt(0) && belowPercentOf(onHand, p.revisedQty, "10") && prog!.remaining.gt(0);
    rows.push({
      materialId,
      name: material.nameAr,
      unit: material.baseUnit.nameAr,
      planned: p?.plannedQty.toFixed(3) ?? null,
      revised: p?.revisedQty.toFixed(3) ?? null,
      received: received.toFixed(3),
      issued: (b?.issuedTotal ?? ZERO).toFixed(3),
      returned: (b?.returnedTotal ?? ZERO).toFixed(3),
      onHand: onHand.toFixed(3),
      remaining: prog?.remaining.toFixed(3) ?? null,
      variance: variance?.toFixed(3) ?? null,
      percent: p ? (planPercent(received, p.revisedQty)?.toFixed(1) ?? null) : null,
      inPlan,
      over,
      low,
      plannedUnitCost: money ? (p?.plannedUnitCost?.toFixed(4) ?? null) : null,
    });
  }
  rows.sort((a, b) => Number(b.over) - Number(a.over) || a.name.localeCompare(b.name, "ar"));
  return rows.filter((r) =>
    filter === "attention"
      ? r.over || r.low
      : filter === "over"
        ? r.over
        : filter === "notReceived"
          ? r.inPlan && D(r.received).isZero()
          : filter === "low"
            ? r.low
            : true,
  );
}

const PAGE = 50;

export async function movementHistory(
  ctx: Ctx,
  projectId: string,
  f: { materialId?: string; status?: "POSTED" | "PENDING_APPROVAL" | "REJECTED"; page?: number } = {},
) {
  const store = await storeFor(ctx, projectId);
  const money = can(ctx, "finance.view");
  const where = {
    storeId: store.id,
    ...(f.materialId ? { materialId: f.materialId } : {}),
    ...(f.status ? { status: f.status } : {}),
  };
  const page = Math.max(1, f.page ?? 1);
  const [rows, total] = await Promise.all([
    db.stockMovement.findMany({
      where,
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * PAGE,
      take: PAGE,
      select: {
        id: true,
        type: true,
        status: true,
        qty: true,
        qtyBase: true,
        totalCost: true,
        reason: true,
        clientSupplied: true,
        occurredAt: true,
        createdById: true,
        material: { select: { id: true, nameAr: true, baseUnit: { select: { nameAr: true } } } },
        unit: { select: { nameAr: true } },
        supplier: { select: { name: true } },
        contractor: { select: { name: true } },
        reversedBy: { select: { id: true } },
        reversesMovement: { select: { type: true } },
        counterpartMovement: { select: { store: { select: { project: { select: { code: true } } } } } },
        counterpartOf: { select: { status: true, store: { select: { project: { select: { code: true } } } } } },
        variance: { select: { overQty: true, reason: true, status: true } },
      },
    }),
    db.stockMovement.count({ where }),
  ]);
  const users = await db.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.createdById))] } },
    select: { id: true, name: true },
  });
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  const canReverse = can(ctx, "stock.adjust");
  return {
    total,
    pageSize: PAGE,
    rows: rows.map((m) => ({
      id: m.id,
      type: m.type,
      status: m.status,
      qty: m.qty.toFixed(3),
      unit: m.unit.nameAr,
      qtyBase: m.qtyBase.toFixed(3),
      baseUnit: m.material.baseUnit.nameAr,
      material: m.material.nameAr,
      materialId: m.material.id,
      party: m.supplier?.name ?? m.contractor?.name ?? (m.clientSupplied ? "توريد العميل" : null),
      otherSite: m.counterpartMovement?.store.project?.code ?? m.counterpartOf?.store.project?.code ?? null,
      reason: m.reason,
      reversesType: m.reversesMovement?.type ?? null,
      reversed: !!m.reversedBy,
      variance: m.variance
        ? { overQty: m.variance.overQty.toFixed(3), reason: m.variance.reason, status: m.variance.status }
        : null,
      by: nameOf.get(m.createdById) ?? "",
      occurredAt: m.occurredAt.toISOString(),
      totalCost: money ? (m.totalCost?.toFixed(2) ?? null) : null,
      canReverse:
        canReverse &&
        m.status === "POSTED" &&
        !m.reversedBy &&
        m.type !== "REVERSAL" &&
        m.type !== "TRANSFER_IN" &&
        !(m.type === "TRANSFER_OUT" && m.counterpartOf && m.counterpartOf.status !== "REJECTED"),
    })),
  };
}
export type MovementRow = Awaited<ReturnType<typeof movementHistory>>["rows"][number];

/** Transfers waiting for this site to confirm (no variance yet). */
export async function incomingTransfers(ctx: Ctx, projectId: string) {
  const store = await storeFor(ctx, projectId);
  const rows = await db.stockMovement.findMany({
    where: { storeId: store.id, type: "TRANSFER_IN", status: "PENDING_APPROVAL", variance: null },
    orderBy: { occurredAt: "asc" },
    select: {
      id: true,
      qty: true,
      occurredAt: true,
      reason: true,
      unit: { select: { nameAr: true } },
      material: { select: { nameAr: true } },
      counterpartMovement: { select: { store: { select: { project: { select: { code: true, name: true } } } } } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    material: r.material.nameAr,
    qty: r.qty.toFixed(3),
    unit: r.unit.nameAr,
    from: r.counterpartMovement?.store.project
      ? `${r.counterpartMovement.store.project.code} — ${r.counterpartMovement.store.project.name}`
      : "",
    reason: r.reason,
    occurredAt: r.occurredAt.toISOString(),
  }));
}

/** Materials for the movement form: the site's plan first (with remaining), then a catalog search. */
export async function materialOptions(ctx: Ctx, projectId: string, q?: string) {
  await storeFor(ctx, projectId);
  const key = q ? normalizeArabic(q) : "";
  const rows = await db.material.findMany({
    where: {
      isActive: true,
      ...(key ? { searchKey: { contains: key } } : { stockPlans: { some: { projectId } } }),
    },
    orderBy: { nameAr: "asc" },
    take: 50,
    select: {
      id: true,
      nameAr: true,
      baseUnit: { select: { id: true, nameAr: true } },
      conversions: { select: { factor: true, fromUnit: { select: { id: true, nameAr: true } }, toUnitId: true } },
      stockPlans: { where: { projectId }, select: { revisedQty: true } },
    },
  });
  return rows.map((m) => ({
    id: m.id,
    name: m.nameAr,
    inPlan: m.stockPlans.length > 0,
    units: [
      { id: m.baseUnit.id, name: m.baseUnit.nameAr, factor: "1" },
      ...m.conversions
        .filter((c) => c.toUnitId === m.baseUnit.id)
        .map((c) => ({ id: c.fromUnit.id, name: c.fromUnit.nameAr, factor: c.factor.toFixed(6) })),
    ],
  }));
}
export type MaterialOption = Awaited<ReturnType<typeof materialOptions>>[number];

export async function partyOptions(ctx: Ctx) {
  assertCan(ctx, "stock.view", { list: true });
  const [suppliers, contractors] = await Promise.all([
    db.supplier.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
      take: 300,
    }),
    db.contractor.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
      take: 300,
    }),
  ]);
  return { suppliers, contractors };
}

/** Pending purchase requests and over-plan approvals of a site. */
export async function purchaseRequests(ctx: Ctx, projectId: string) {
  await storeFor(ctx, projectId);
  const rows = await db.purchaseRequest.findMany({
    where: { projectId },
    orderBy: { createdAt: "desc" },
    take: 30,
    select: {
      id: true,
      status: true,
      neededBy: true,
      note: true,
      createdAt: true,
      decisionNote: true,
      lines: {
        select: {
          qty: true,
          overPlan: true,
          reason: true,
          unit: { select: { nameAr: true } },
          material: { select: { nameAr: true } },
        },
      },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    neededBy: r.neededBy?.toISOString().slice(0, 10) ?? null,
    note: r.note,
    decisionNote: r.decisionNote,
    createdAt: r.createdAt.toISOString(),
    lines: r.lines.map((l) => ({
      material: l.material.nameAr,
      qty: l.qty.toFixed(3),
      unit: l.unit.nameAr,
      overPlan: l.overPlan,
      reason: l.reason,
    })),
  }));
}

/** Cross-site overview for /inventory (inventory.view: O, M, SK). */
export async function inventoryOverview(ctx: Ctx) {
  assertCan(ctx, "inventory.view");
  const stores = await db.store.findMany({
    where: { kind: "SITE", project: { status: { not: "CLOSED" } } },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      project: { select: { id: true, code: true, name: true, status: true } },
      _count: { select: { balances: true } },
    },
  });
  const pending = await db.stockMovement.groupBy({
    by: ["storeId", "type"],
    where: { status: "PENDING_APPROVAL" },
    _count: true,
  });
  const p = new Map<string, { variances: number; transfers: number }>();
  for (const g of pending) {
    const cur = p.get(g.storeId) ?? { variances: 0, transfers: 0 };
    if (g.type === "TRANSFER_IN") cur.transfers += g._count;
    else cur.variances += g._count;
    p.set(g.storeId, cur);
  }
  const out = stores.map((s) => ({
    storeId: s.id,
    name: s.name,
    project: s.project!,
    materials: s._count.balances,
    pendingVariances: p.get(s.id)?.variances ?? 0,
    pendingTransfers: p.get(s.id)?.transfers ?? 0,
  }));
  // exception-first: stores with decisions waiting come first
  return out.sort((a, b) => b.pendingVariances + b.pendingTransfers - (a.pendingVariances + a.pendingTransfers));
}
