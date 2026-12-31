/** Reads for change orders and contractors on a project (staff). Prices are staff-only (never in portal DTOs). */
import "server-only";
import { assertCan, can, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { NotFound } from "@/lib/errors";
import { normalizeArabic } from "@/lib/arabic";
import { heldBack, lineTotal, moneyDiff, sum, ZERO } from "@/lib/money";
import { dateOnly } from "@/lib/time";
import { changeOrderPlanDelta } from "./change-orders";
import { assertProjectAccess } from "./repo";
import { unitNamer } from "@/modules/catalog/units";

export async function listChangeOrders(ctx: Ctx, projectId: string) {
  await assertProjectAccess(ctx, projectId);
  assertCan(ctx, "finance.view");
  const rows = await db.changeOrder.findMany({
    where: { projectId },
    orderBy: { createdAt: "desc" },
    select: { id: true, number: true, title: true, status: true, total: true, createdAt: true, clientDecisionAt: true },
  });
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    title: r.title,
    status: r.status,
    total: r.total.toFixed(2),
    createdAt: r.createdAt.toISOString(),
    decidedAt: r.clientDecisionAt?.toISOString() ?? null,
  }));
}

export async function getChangeOrder(ctx: Ctx, changeOrderId: string) {
  assertCan(ctx, "finance.view");
  const co = await db.changeOrder.findUnique({
    where: { id: changeOrderId },
    select: {
      id: true,
      projectId: true,
      number: true,
      title: true,
      reason: true,
      status: true,
      subtotal: true,
      total: true,
      supervisionPct: true,
      submittedAt: true,
      approvedAt: true,
      clientDecisionAt: true,
      rejectReason: true,
      lines: {
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        select: {
          id: true,
          descriptionAr: true,
          unitSnapshot: true,
          qtyDelta: true,
          unitPrice: true,
          lineTotal: true,
          estimateLineId: true,
          catalogItemId: true,
          componentsSnapshot: true,
        },
      },
    },
  });
  if (!co) throw NotFound("أمر التغيير");
  await assertProjectAccess(ctx, co.projectId);
  const delta = changeOrderPlanDelta(co.lines);
  const mats = await db.material.findMany({
    where: { id: { in: [...delta.keys()] } },
    select: { id: true, nameAr: true, baseUnit: { select: { nameAr: true } } },
  });
  const units = await db.unit.findMany({ where: { code: { in: [...new Set(co.lines.map((l) => l.unitSnapshot))] } } });
  const unitName = new Map(units.map((u) => [u.code, u.nameAr]));
  return {
    id: co.id,
    projectId: co.projectId,
    number: co.number,
    title: co.title,
    reason: co.reason,
    status: co.status,
    subtotal: co.subtotal.toFixed(2),
    supervisionAmount: moneyDiff(co.total, co.subtotal).toFixed(2),
    total: co.total.toFixed(2),
    supervisionPct: co.supervisionPct.toFixed(3),
    submittedAt: co.submittedAt?.toISOString() ?? null,
    decidedAt: co.clientDecisionAt?.toISOString() ?? null,
    rejectReason: co.rejectReason,
    canEdit: can(ctx, "changeOrder.manage"),
    lines: co.lines.map((l) => ({
      id: l.id,
      descriptionAr: l.descriptionAr,
      unit: unitName.get(l.unitSnapshot) ?? l.unitSnapshot,
      qtyDelta: l.qtyDelta.toFixed(3),
      unitPrice: l.unitPrice.toFixed(4),
      lineTotal: l.lineTotal.toFixed(2),
      source: l.estimateLineId ? "estimate" : l.catalogItemId ? "catalog" : "free",
    })),
    planDelta: mats.map((m) => ({
      materialId: m.id,
      name: m.nameAr,
      unit: m.baseUnit.nameAr,
      delta: delta.get(m.id)!.toFixed(3),
    })),
  };
}
export type ChangeOrderDto = Awaited<ReturnType<typeof getChangeOrder>>;

/** Lines of the project's accepted version (to amend in a change order). */
export async function estimateLineOptions(ctx: Ctx, projectId: string) {
  assertCan(ctx, "changeOrder.manage");
  const p = await db.project.findUnique({ where: { id: projectId }, select: { acceptedVersionId: true } });
  if (!p?.acceptedVersionId) return [];
  const lines = await db.estimateLine.findMany({
    where: { versionId: p.acceptedVersionId },
    orderBy: [{ section: { sortOrder: "asc" } }, { sortOrder: "asc" }],
    select: {
      id: true,
      descriptionSnapshotAr: true,
      qty: true,
      unitSnapshot: true,
      section: { select: { titleAr: true } },
    },
  });
  const unit = await unitNamer();
  return lines.map((l) => ({
    id: l.id,
    label: `${l.section.titleAr} — ${l.descriptionSnapshotAr}`,
    qty: l.qty.toFixed(3),
    unit: unit(l.unitSnapshot),
  }));
}

export async function catalogItemOptions(ctx: Ctx, q: string) {
  assertCan(ctx, "changeOrder.manage");
  const key = normalizeArabic(q);
  const rows = await db.catalogItem.findMany({
    where: { isActive: true, ...(key ? { searchKey: { contains: key } } : {}) },
    orderBy: { nameAr: "asc" },
    take: 30,
    select: { id: true, nameAr: true, unit: { select: { nameAr: true } } },
  });
  return rows.map((r) => ({ id: r.id, label: r.nameAr, unit: r.unit.nameAr }));
}

export async function projectContractors(ctx: Ctx, projectId: string) {
  await assertProjectAccess(ctx, projectId);
  const money = can(ctx, "finance.view");
  const [assignments, payments, logs] = await Promise.all([
    db.contractorAssignment.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        trade: true,
        basis: true,
        agreedRate: true,
        agreedTotal: true,
        retentionPct: true,
        startedAt: true,
        endedAt: true,
        note: true,
        contractor: { select: { id: true, name: true, phone: true } },
      },
    }),
    money
      ? db.contractorPayment.findMany({
          where: { projectId },
          orderBy: { paidAt: "desc" },
          select: {
            id: true,
            amount: true,
            method: true,
            paidAt: true,
            note: true,
            voidedAt: true,
            voidReason: true,
            contractorId: true,
            contractor: { select: { name: true } },
            receiptAsset: { select: { id: true, mime: true } },
          },
        })
      : Promise.resolve([]),
    workLogs(projectId),
  ]);
  const paidBy = new Map<string, string[]>();
  for (const p of payments)
    if (!p.voidedAt) paidBy.set(p.contractorId, [...(paidBy.get(p.contractorId) ?? []), p.amount.toFixed(2)]);
  const shown = new Set<string>();
  return {
    assignments: assignments.map((a) => ({
      id: a.id,
      contractor: a.contractor,
      trade: a.trade,
      basis: a.basis,
      agreedRate: money ? (a.agreedRate?.toFixed(4) ?? null) : null,
      agreedTotal: money ? (a.agreedTotal?.toFixed(2) ?? null) : null,
      retentionPct: money ? a.retentionPct.toString() : null,
      startedAt: a.startedAt ? dateOnly(a.startedAt) : null,
      endedAt: a.endedAt ? dateOnly(a.endedAt) : null,
      note: a.note,
      // one figure per contractor (payments are per contractor, not per assignment)
      paid: money
        ? shown.has(a.contractor.id)
          ? null
          : (shown.add(a.contractor.id), sum(paidBy.get(a.contractor.id) ?? []).toFixed(2))
        : null,
    })),
    payments: payments.map((p) => ({
      id: p.id,
      contractor: p.contractor.name,
      amount: p.amount.toFixed(2),
      method: p.method,
      paidAt: p.paidAt.toISOString(),
      note: p.note,
      voided: !!p.voidedAt,
      voidReason: p.voidReason,
      receipt: p.receiptAsset ? { id: p.receiptAsset.id, image: p.receiptAsset.mime.startsWith("image/") } : null,
    })),
    work: contractorWork(logs, assignments, paidBy, money),
  };
}

async function workLogs(projectId: string) {
  const rows = await db.contractorWorkLog.findMany({
    where: { projectId },
    orderBy: [{ workDate: "desc" }, { id: "desc" }],
    select: {
      id: true,
      workDate: true,
      qtyDone: true,
      workers: true,
      note: true,
      estimateLineId: true,
      estimateLine: { select: { descriptionSnapshotAr: true, unitSnapshot: true } },
      task: { select: { title: true, dailyReport: { select: { id: true, author: { select: { name: true } } } } } },
      contractor: { select: { id: true, name: true, phone: true } },
    },
  });
  const unit = await unitNamer();
  return rows.map((r) => ({
    ...r,
    unit: r.estimateLine ? unit(r.estimateLine.unitSnapshot) : null,
    // work outside the estimate is named by its task
    lineKey: r.estimateLineId ?? `task:${r.task?.title ?? ""}`,
    label: r.estimateLine?.descriptionSnapshotAr ?? r.task?.title ?? r.note ?? "—",
  }));
}

/**
 * What each contractor did on the site, next to what was paid. A value (quantity × rate) is shown only when it cannot
 * be wrong: every assignment of that contractor here is per unit at one same rate, and every logged line has the same
 * unit. Otherwise quantities only. What is held back until hand-over comes off what is due the same way: known only when
 * all their assignments here agreed on one percent, and released when the last of them ends (a log names no assignment).
 * Nothing is ever paid from this.
 */
function contractorWork(
  logs: Awaited<ReturnType<typeof workLogs>>,
  assignments: {
    basis: string;
    agreedRate: { toFixed(n: number): string } | null;
    retentionPct: { toString(): string };
    endedAt: Date | null;
    contractor: { id: string };
  }[],
  paidBy: Map<string, string[]>,
  money: boolean,
) {
  const by = new Map<string, typeof logs>();
  for (const l of logs) by.set(l.contractor.id, [...(by.get(l.contractor.id) ?? []), l]);
  return [...by.values()]
    .map((rows) => {
      const contractor = rows[0]!.contractor;
      const mine = assignments.filter((a) => a.contractor.id === contractor.id);
      const rates = new Set(mine.map((a) => (a.basis === "PER_UNIT" ? (a.agreedRate?.toFixed(4) ?? null) : null)));
      const perUnit = mine.length > 0 && rates.size === 1 && !rates.has(null);
      const measured = rows.filter((r) => r.qtyDone !== null);
      const oneUnit = measured.every((r) => r.unit !== null) && new Set(measured.map((r) => r.unit)).size === 1;
      const rate = money && perUnit && oneUnit ? [...rates][0]! : null;
      const lines = new Map<string, typeof rows>();
      for (const r of rows) lines.set(r.lineKey, [...(lines.get(r.lineKey) ?? []), r]);
      const totals = [...lines].map(([key, of]) => {
        const qty = sum(of.map((r) => r.qtyDone?.toFixed(3) ?? "0"));
        return {
          key,
          label: of[0]!.label,
          unit: of[0]!.unit,
          qty: qty.toFixed(3),
          value: rate ? lineTotal(qty, rate).toFixed(2) : null,
        };
      });
      const value = rate ? sum(totals.map((x) => x.value!)) : null;
      const paid = money ? sum(paidBy.get(contractor.id) ?? []) : null;
      const pcts = new Set(mine.map((a) => a.retentionPct.toString()));
      const heldPct = value && pcts.size === 1 && !pcts.has("0") ? [...pcts][0]! : null;
      const held = value && heldPct ? heldBack(value, mine.some((a) => !a.endedAt) ? heldPct : "0") : null;
      return {
        contractor,
        rate,
        perUnit,
        rows: rows.map((r) => ({
          id: r.id,
          workDate: dateOnly(r.workDate),
          label: r.label,
          qty: r.qtyDone?.toFixed(3) ?? null,
          unit: r.unit,
          workers: r.workers,
          report: r.task?.dailyReport ? { id: r.task.dailyReport.id, author: r.task.dailyReport.author.name } : null,
        })),
        lines: totals,
        value: value?.toFixed(2) ?? null,
        heldPct,
        held: held?.toFixed(2) ?? null,
        paid: paid?.toFixed(2) ?? null,
        difference: value && paid ? moneyDiff(moneyDiff(value, held ?? ZERO), paid).toFixed(2) : null,
      };
    })
    .sort((a, b) => a.contractor.name.localeCompare(b.contractor.name, "ar"));
}

export type ContractorWork = Awaited<ReturnType<typeof projectContractors>>["work"];

export async function contractorOptions(ctx: Ctx) {
  assertCan(ctx, "contractor.assign");
  return db.contractor.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true, trades: true },
  });
}
