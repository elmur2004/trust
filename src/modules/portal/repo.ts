/** Portal reads: CLIENT only, scoped to memberships, returned as portal DTOs only. */
import "server-only";
import { assertCan, LIST, scopedProjectWhere, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { NotFound } from "@/lib/errors";
import {
  toPortalDay,
  toPortalPhoto,
  toPortalProject,
  type PortalDayDTO,
  type PortalPhotoDTO,
  type PortalProjectDTO,
  toPortalInvoice,
  toPortalLock,
  toPortalPayment,
  type PortalEstimateDTO,
  type PortalLockDTO,
} from "./dto.portal";
import { activeLock, assertPortalOpen } from "./lock";
import { D, itemProgressPct, sum, ZERO } from "@/lib/money";
import { getSettings } from "@/modules/settings/service";
import { unitNamer } from "@/modules/catalog/units";

export async function listMyProjects(ctx: Ctx): Promise<PortalProjectDTO[]> {
  assertCan(ctx, "portal.view");
  assertCan(ctx, "project.view", LIST);
  const rows = await db.project.findMany({
    where: scopedProjectWhere(ctx),
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      code: true,
      name: true,
      status: true,
      startDate: true,
      plannedEndDate: true,
      handedOverAt: true,
    },
  });
  return rows.map(toPortalProject);
}

/** Approved photos of one of the client's projects (423 while the portal is locked). */
export async function portalGallery(ctx: Ctx, projectId: string, take = 500): Promise<PortalPhotoDTO[]> {
  assertCan(ctx, "media.viewApproved", { projectId });
  const p = await db.project.findFirst({ where: { id: projectId, ...scopedProjectWhere(ctx) }, select: { id: true } });
  if (!p) throw NotFound("المشروع");
  await assertPortalOpen(projectId);
  const rows = await db.mediaAsset.findMany({
    where: { projectId, kind: "PHOTO", visibility: "CLIENT_APPROVED", purgedAt: null },
    select: { id: true, takenAt: true, publication: { select: { caption: true } } },
    orderBy: [{ takenAt: "desc" }, { id: "desc" }],
    take,
  });
  return rows.map(toPortalPhoto);
}

/** "النهارده حصل إيه": accepted reports only, in client wording. */
export async function portalFeed(ctx: Ctx, projectId: string, limit = 14): Promise<PortalDayDTO[]> {
  assertCan(ctx, "project.view", { projectId });
  const p = await db.project.findFirst({ where: { id: projectId, ...scopedProjectWhere(ctx) }, select: { id: true } });
  if (!p) throw NotFound("المشروع");
  await assertPortalOpen(projectId);
  const rows = await db.dailyReport.findMany({
    where: { projectId, status: "ACCEPTED" },
    select: {
      workDate: true,
      clientNote: true,
      tasks: {
        select: { title: true, clientLabel: true, clientVisible: true, status: true },
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: { workDate: "desc" },
    take: limit * 3,
  });
  // one entry per day (several engineers may report the same site)
  const byDay = new Map<string, PortalDayDTO>();
  for (const r of rows.map(toPortalDay)) {
    const prev = byDay.get(r.workDate);
    if (prev) {
      prev.items.push(...r.items.filter((x) => !prev.items.includes(x)));
      prev.note = prev.note ?? r.note;
    } else byDay.set(r.workDate, r);
  }
  return [...byDay.values()].filter((d) => d.items.length || d.note).slice(0, limit);
}

// ───────── phase 7 ─────────

/** The client's own project or 404 (scope + ownership); the lock is checked by the caller. */
export async function portalProject(ctx: Ctx, projectId: string) {
  assertCan(ctx, "portal.view");
  assertCan(ctx, "project.view", { projectId });
  const p = await db.project.findFirst({
    where: { id: projectId, ...scopedProjectWhere(ctx) },
    select: {
      id: true,
      code: true,
      name: true,
      status: true,
      startDate: true,
      plannedEndDate: true,
      handedOverAt: true,
      acceptedVersionId: true,
    },
  });
  if (!p) throw NotFound("المشروع");
  return p;
}

/** The lock card for the layout guard, or null when the portal is open (override included). */
export async function portalLockState(ctx: Ctx, projectId: string): Promise<PortalLockDTO | null> {
  await portalProject(ctx, projectId);
  const lock = await activeLock(projectId);
  if (!lock) return null;
  const inv = lock.invoiceId
    ? await db.invoice.findUnique({
        where: { id: lock.invoiceId },
        select: { id: true, number: true, total: true, paidAmount: true, dueDate: true },
      })
    : null;
  const s = await getSettings(db, ["finance.portal.paymentInstructions"]);
  return toPortalLock({
    invoice: inv,
    message: lock.message,
    instructions: String(s["finance.portal.paymentInstructions"] ?? ""),
  });
}

/**
 * Home: progress % (line-total-weighted item progress from accepted reports), next payment milestone, open
 * invoices and the latest days of the feed. 423 while locked.
 */
export async function portalHome(ctx: Ctx, projectId: string) {
  const p = await portalProject(ctx, projectId);
  await assertPortalOpen(projectId);
  let progress: string | null = null;
  if (p.acceptedVersionId) {
    const lines = await db.estimateLine.findMany({
      where: { versionId: p.acceptedVersionId },
      select: { id: true, qty: true, lineTotal: true },
    });
    const done = await db.task.groupBy({
      by: ["estimateLineId"],
      where: { projectId, status: "DONE", estimateLineId: { not: null }, dailyReport: { status: "ACCEPTED" } },
      _sum: { doneQty: true },
    });
    const weight = sum(lines.map((l) => l.lineTotal));
    if (weight.gt(0)) {
      const weighted = lines.reduce((acc, l) => {
        const d = done.find((x) => x.estimateLineId === l.id)?._sum.doneQty;
        const pct = itemProgressPct(d ? [d] : [], l.qty) ?? ZERO;
        return acc.plus(pct.times(D(l.lineTotal)));
      }, ZERO);
      progress = weighted.div(weight).toDecimalPlaces(0).toString();
    }
  }
  // a milestone that is already invoiced shows under the open invoices; listing it again would look like a second debt
  const nextMilestone = await db.paymentMilestone.findFirst({
    where: { projectId, invoices: { none: { status: { in: ["ISSUED", "PARTIALLY_PAID", "PAID"] } } } },
    orderBy: [{ sortOrder: "asc" }],
    select: { label: true, amount: true, dueDate: true },
  });
  const open = await db.invoice.findMany({
    where: { projectId, status: { in: ["ISSUED", "PARTIALLY_PAID"] } },
    orderBy: [{ dueDate: "asc" }],
    select: {
      id: true,
      number: true,
      issueDate: true,
      dueDate: true,
      status: true,
      total: true,
      paidAmount: true,
      lines: true,
    },
  });
  return {
    project: toPortalProject(p),
    progress,
    nextMilestone: nextMilestone
      ? {
          label: nextMilestone.label,
          amount: nextMilestone.amount.toFixed(2),
          dueDate: nextMilestone.dueDate?.toISOString().slice(0, 10) ?? null,
        }
      : null,
    openInvoices: open.map(toPortalInvoice),
    feed: await portalFeed(ctx, projectId, 7),
    photos: await portalGallery(ctx, projectId, 4),
    /** Change orders that wait for this client's answer (they are on the estimate page). */
    waitingChangeOrders: await db.changeOrder.count({ where: { projectId, status: "PENDING_CLIENT" } }),
  };
}

/** Issued invoices of the project and the payments allocated to them. 423 while locked. */
export async function portalInvoices(ctx: Ctx, projectId: string) {
  await portalProject(ctx, projectId);
  await assertPortalOpen(projectId);
  const invoices = await db.invoice.findMany({
    where: { projectId, status: { in: ["ISSUED", "PARTIALLY_PAID", "PAID"] } },
    orderBy: [{ issueDate: "desc" }],
    select: {
      id: true,
      number: true,
      issueDate: true,
      dueDate: true,
      status: true,
      total: true,
      paidAmount: true,
      lines: true,
    },
  });
  const payments = await db.clientPayment.findMany({
    where: { voidedAt: null, allocations: { some: { invoice: { projectId } } } },
    orderBy: { receivedAt: "desc" },
    select: {
      id: true,
      receivedAt: true,
      method: true,
      // only what went to this project's invoices: the client may have other projects on the same payment
      allocations: {
        where: { invoice: { projectId } },
        select: { amount: true, invoice: { select: { number: true } } },
      },
    },
  });
  return { invoices: invoices.map(toPortalInvoice), payments: payments.map(toPortalPayment) };
}

/** The accepted estimate and its change orders in client terms (no prices per line, no costs). 423 while locked. */
export async function portalEstimate(ctx: Ctx, projectId: string): Promise<PortalEstimateDTO> {
  const p = await portalProject(ctx, projectId);
  await assertPortalOpen(projectId);
  const v = p.acceptedVersionId
    ? await db.estimateVersion.findUnique({
        where: { id: p.acceptedVersionId },
        select: {
          versionNo: true,
          grandTotal: true,
          sections: {
            orderBy: { sortOrder: "asc" },
            select: {
              titleAr: true,
              lines: {
                orderBy: { sortOrder: "asc" },
                select: { descriptionSnapshotAr: true, qty: true, unitSnapshot: true },
              },
            },
          },
        },
      })
    : null;
  const cos = await db.changeOrder.findMany({
    where: { projectId, status: { in: ["PENDING_CLIENT", "APPROVED", "REJECTED"] } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      number: true,
      title: true,
      status: true,
      total: true,
      lines: { select: { descriptionAr: true, qtyDelta: true, unitSnapshot: true } },
    },
  });
  const unit = await unitNamer();
  return {
    versionNo: v?.versionNo ?? null,
    total: v ? v.grandTotal.toFixed(2) : null,
    sections: (v?.sections ?? []).map((s) => ({
      title: s.titleAr,
      lines: s.lines.map((l) => ({
        description: l.descriptionSnapshotAr,
        qty: l.qty.toString(),
        unit: unit(l.unitSnapshot),
      })),
    })),
    changeOrders: cos.map((c) => ({
      id: c.id,
      code: c.number,
      title: c.title,
      status: c.status,
      total: c.total.toFixed(2),
      lines: c.lines.map((l) => ({
        description: l.descriptionAr,
        qtyDelta: l.qtyDelta.toString(),
        unit: unit(l.unitSnapshot),
      })),
    })),
  };
}
