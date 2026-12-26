/** Portal reads: CLIENT only, scoped to memberships, returned as portal DTOs only. */
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { assertCan, LIST, scopedProjectWhere, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { Forbidden, NotFound } from "@/lib/errors";
import {
  toPortalDay,
  toPortalPhoto,
  photoSection,
  toPortalProject,
  type PortalDayDTO,
  type PortalPhotoDTO,
  type PortalProjectDTO,
  toPortalInvoice,
  toPortalLock,
  toPortalPayment,
  toPortalQuotation,
  toPortalSentEstimate,
  type PortalDocumentsDTO,
  type PortalEstimateDTO,
  type PortalLockDTO,
  type PortalSentEstimateDTO,
} from "./dto.portal";
import { activeLock, assertClientPortalOpen, assertPortalOpen, clientActiveLock } from "./lock";
import { unreadCounts } from "@/modules/chat/repo";
import { isEnded } from "@/modules/projects/status";
import { asDbDate, todayCairo } from "@/lib/time";
import { GALLERY_PAGE } from "@/modules/media/links";
import { D, itemProgressPct, sum, ZERO } from "@/lib/money";
import { getSettings } from "@/modules/settings/service";
import { unitNamer } from "@/modules/catalog/units";
import { lineProgressPct } from "@/modules/tasks/progress";

export async function listMyProjects(ctx: Ctx): Promise<PortalProjectDTO[]> {
  assertCan(ctx, "portal.view");
  assertCan(ctx, "project.view", LIST);
  const rows = await db.project.findMany({
    where: { ...scopedProjectWhere(ctx), status: { not: "CANCELLED" } }, // made by mistake: the client never sees it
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

/** The client's own project with an open portal, then only the photos published to them. */
async function approvedPhotos(ctx: Ctx, projectId: string) {
  assertCan(ctx, "media.viewApproved", { projectId });
  const p = await db.project.findFirst({ where: { id: projectId, ...scopedProjectWhere(ctx) }, select: { id: true } });
  if (!p) throw NotFound("المشروع");
  await assertPortalOpen(projectId);
  return { projectId, kind: "PHOTO" as const, visibility: "CLIENT_APPROVED" as const, purgedAt: null };
}

/** The photos of one section (بند): filed there by the manager, or else through their task's line. null: of none. */
function ofSection(title: string | null) {
  if (title === null) return { estimateSectionId: null, OR: [{ taskId: null }, { task: { estimateLineId: null } }] };
  return {
    OR: [
      { estimateSection: { titleAr: title } },
      { estimateSectionId: null, task: { estimateLine: { section: { titleAr: title } } } },
    ],
  };
}

const sectionSelect = {
  estimateSection: { select: { titleAr: true } },
  task: { select: { estimateLine: { select: { section: { select: { titleAr: true } } } } } },
} as const;

/** Approved photos of one of the client's projects, newest first (423 while the portal is locked). */
export async function portalGallery(
  ctx: Ctx,
  projectId: string,
  take = GALLERY_PAGE,
  filter: { section?: string | null } = {},
): Promise<PortalPhotoDTO[]> {
  const where = await approvedPhotos(ctx, projectId);
  const rows = await db.mediaAsset.findMany({
    where: { ...where, ...(filter.section === undefined ? {} : ofSection(filter.section)) },
    select: { id: true, takenAt: true, publication: { select: { caption: true } }, ...sectionSelect },
    orderBy: [{ takenAt: "desc" }, { id: "desc" }],
    take,
  });
  return rows.map(toPortalPhoto);
}

/** How many published photos there are, per section, and how many go in one ZIP. */
export async function portalGalleryInfo(ctx: Ctx, projectId: string) {
  const where = await approvedPhotos(ctx, projectId);
  const rows = await db.mediaAsset.findMany({ where, select: sectionSelect });
  const counts = new Map<string | null, number>();
  for (const r of rows) counts.set(photoSection(r), (counts.get(photoSection(r)) ?? 0) + 1);
  const sections = [...counts]
    .map(([title, count]) => ({ title, count }))
    // named sections first, the rest last
    .sort((a, b) => (a.title === null ? 1 : b.title === null ? -1 : a.title.localeCompare(b.title, "ar")));
  const s = await getSettings(db, ["media.zipMaxFiles"]);
  return { total: rows.length, sections, zipMax: Math.max(1, Number(s["media.zipMaxFiles"])) };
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
  let stage: { current: string | null; next: string | null } | null = null;
  if (p.acceptedVersionId) {
    const lines = await db.estimateLine.findMany({
      where: { versionId: p.acceptedVersionId },
      select: { id: true, qty: true, lineTotal: true },
    });
    if (!isEnded(p.status)) stage = await workStage(projectId, p.acceptedVersionId);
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
  const waitingChangeOrders = await db.changeOrder.count({ where: { projectId, status: "PENDING_CLIENT" } });
  return {
    project: toPortalProject(p),
    progress,
    /** The part of the work (بند) the site is in, and the one after it. */
    stage,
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
    waitingChangeOrders,
    /** What else is waiting for this client. */
    awaiting: {
      invoices: open.length,
      unread: (await unreadCounts(ctx)).projects[projectId] ?? 0,
      estimates: (await sentEstimates(ctx, projectId)).length,
    },
  };
}

/** The section of the latest accepted work, and the next one (in the estimate's order) that is not finished. */
async function workStage(projectId: string, versionId: string) {
  const sections = await db.estimateSection.findMany({
    where: { versionId },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    select: { id: true, titleAr: true, lines: { select: { id: true, qty: true } } },
  });
  const latest = await db.task.findFirst({
    where: {
      projectId,
      status: "DONE",
      estimateLine: { versionId },
      dailyReport: { status: "ACCEPTED" },
    },
    orderBy: [{ dailyReport: { workDate: "desc" } }, { completedAt: "desc" }, { id: "desc" }],
    select: { estimateLine: { select: { sectionId: true } } },
  });
  const pct = await lineProgressPct(
    projectId,
    sections.flatMap((s) => s.lines),
  );
  const unfinished = (s: (typeof sections)[number]) =>
    s.lines.some((l) => {
      const v = pct.get(l.id);
      return !!v && D(v).lt(100);
    });
  const at = sections.findIndex((s) => s.id === latest?.estimateLine?.sectionId);
  // after the current one first; then anything left behind
  const next = [...sections.slice(at + 1), ...sections.slice(0, Math.max(at, 0))].find(unfinished);
  return { current: sections[at]?.titleAr ?? null, next: next?.titleAr ?? null };
}

/** Issued invoices of the project and the payments allocated to them. 423 while locked. */
export async function portalInvoices(ctx: Ctx, projectId: string) {
  await portalProject(ctx, projectId);
  await assertPortalOpen(projectId);
  return invoicesAndPayments({ projectId });
}

/** Live invoices matching `where`, and what was paid on them (and only on them). */
async function invoicesAndPayments(where: Prisma.InvoiceWhereInput) {
  const invoices = await db.invoice.findMany({
    where: { AND: [where, { status: { in: ["ISSUED", "PARTIALLY_PAID", "PAID"] } }] },
    orderBy: [{ issueDate: "desc" }, { number: "desc" }],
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
  const ids = invoices.map((i) => i.id);
  const payments = await db.clientPayment.findMany({
    where: { voidedAt: null, allocations: { some: { invoiceId: { in: ids } } } },
    orderBy: { receivedAt: "desc" },
    select: {
      id: true,
      receivedAt: true,
      method: true,
      // only what went to these invoices: the same payment may cover another project of the client
      allocations: {
        where: { invoiceId: { in: ids } },
        select: { amount: true, invoice: { select: { number: true } } },
      },
    },
  });
  return { invoices: invoices.map(toPortalInvoice), payments: payments.map(toPortalPayment) };
}

// ───────── the client's own documents ─────────

/** The signed-in client, never anyone else's id. */
function ownClientId(ctx: Ctx): string {
  assertCan(ctx, "portal.view");
  if (!ctx.clientId) throw Forbidden();
  return ctx.clientId;
}

/**
 * Estimates sent to the client that still await a decision. Without a project: those of no site of theirs (the
 * portal's first page). With one: those plus that site's own. Empty while any project of the client is locked.
 */
async function sentEstimates(ctx: Ctx, projectId: string | null): Promise<PortalSentEstimateDTO[]> {
  const clientId = ownClientId(ctx);
  assertCan(ctx, "estimate.viewOwn", LIST);
  if (await clientActiveLock(clientId)) return [];
  const unlinked: Prisma.EstimateWhereInput = { projects: { none: { status: { not: "CANCELLED" } } } };
  const rows = await db.estimateVersion.findMany({
    where: {
      status: "SENT",
      OR: [{ validUntil: null }, { validUntil: { gte: asDbDate(todayCairo()) } }],
      estimate: {
        clientId,
        kind: "ESTIMATE",
        ...(projectId ? { OR: [unlinked, { projects: { some: { id: projectId } } }] } : unlinked),
      },
    },
    orderBy: { sentAt: "desc" },
    select: {
      id: true,
      versionNo: true,
      titleSnapshot: true,
      sentAt: true,
      validUntil: true,
      grandTotal: true,
      estimate: { select: { number: true, title: true } },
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
  });
  if (!rows.length) return [];
  const unit = await unitNamer();
  return rows.map((v) => toPortalSentEstimate(v, unit));
}

/** The locked project that closes the client's documents, or null. */
export async function portalClientLock(ctx: Ctx): Promise<{ projectId: string } | null> {
  const lock = await clientActiveLock(ownClientId(ctx));
  return lock ? { projectId: lock.projectId } : null;
}

/** Quotations, sent estimates and invoices that belong to no site of the client. 423 while any project is locked. */
export async function portalDocuments(ctx: Ctx): Promise<PortalDocumentsDTO> {
  const clientId = ownClientId(ctx);
  assertCan(ctx, "quotation.viewOwn", { list: true });
  assertCan(ctx, "invoice.viewOwn", LIST);
  await assertClientPortalOpen(clientId);
  const quotations = await db.quotation.findMany({
    // never a draft, a cancelled one, or one a newer quotation replaced
    where: { clientId, status: { in: ["SENT", "ACCEPTED", "INVOICED"] }, replacedById: null },
    orderBy: [{ sentAt: "desc" }, { number: "desc" }],
    select: {
      id: true,
      number: true,
      status: true,
      sentAt: true,
      validUntil: true,
      total: true,
      invoices: { select: { status: true } },
    },
  });
  const visible = (await listMyProjects(ctx)).map((p) => p.id);
  const money = await invoicesAndPayments({
    clientId,
    OR: [{ projectId: null }, { projectId: { notIn: visible } }],
  });
  return { quotations: quotations.map(toPortalQuotation), estimates: await sentEstimates(ctx, null), ...money };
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
                select: { id: true, descriptionSnapshotAr: true, qty: true, unitSnapshot: true },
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
  const progress = await lineProgressPct(projectId, v?.sections.flatMap((s) => s.lines) ?? []);
  return {
    accepted: v ? p.acceptedVersionId : null,
    sent: await sentEstimates(ctx, projectId),
    versionNo: v?.versionNo ?? null,
    total: v ? v.grandTotal.toFixed(2) : null,
    sections: (v?.sections ?? []).map((s) => ({
      title: s.titleAr,
      lines: s.lines.map((l) => ({
        description: l.descriptionSnapshotAr,
        qty: l.qty.toString(),
        unit: unit(l.unitSnapshot),
        progress: progress.get(l.id) ?? null,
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
