/**
 * Estimate reads for staff. `internal` (estimate.viewInternalCosts) controls the cost split, contractors, labour
 * rates and margin; without it the DTO carries prices and totals only. Clients never use this repo (phase 7 portal).
 */
import "server-only";
import { idsMatching } from "@/lib/arabic-search";
import { assertCan, can, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { D, estimateMargin, finishingCost, splitByPercents } from "@/lib/money";
import { toLatinDigits } from "@/lib/digits";
import { dateOnly, todayCairo } from "@/lib/time";
import type { ListFilter } from "./schema";

export const PAGE_SIZE = 30;

export interface EstimateListRow {
  id: string;
  number: string | null;
  title: string;
  clientName: string | null;
  versionNo: number;
  versionId: string;
  status: string;
  grandTotal: string;
  regionName: string;
  updatedAt: string;
  sentAt: string | null;
  validUntil: string | null;
}

const arabicDigits = (w: string) => toLatinDigits(w).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]!);

/** Words of a search box, as typed (not normalised: `idsMatching` accepts every spelling itself). */
const wordsOf = (q: string) => q.trim().split(/\s+/).filter(Boolean).slice(0, 8);

/** Every word must be in the title, the number or the client, whatever the Arabic spelling or digits. */
async function searchWords(q: string): Promise<Prisma.EstimateWhereInput[]> {
  return Promise.all(
    wordsOf(q).map(async (w) => ({
      OR: [
        { id: { in: await idsMatching("Estimate", w) } },
        { clientId: { in: await idsMatching("Client", w) } },
        // a title written with Arabic digits, searched with either kind
        ...(/\d/.test(toLatinDigits(w)) ? [{ title: { contains: arabicDigits(w) } }] : []),
      ],
    })),
  );
}

export async function listEstimates(
  ctx: Ctx,
  f: ListFilter,
): Promise<{ rows: EstimateListRow[]; total: number; pageSize: number }> {
  assertCan(ctx, "estimate.view");
  const where: Prisma.EstimateWhereInput = {
    kind: "ESTIMATE",
    ...(f.clientId ? { clientId: f.clientId } : {}),
    ...(f.q ? { AND: await searchWords(f.q) } : {}),
    ...(f.status ? { versions: { some: { status: f.status } } } : {}),
  };
  const [total, rows] = await Promise.all([
    db.estimate.count({ where }),
    db.estimate.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      skip: (f.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        number: true,
        title: true,
        updatedAt: true,
        client: { select: { name: true } },
        versions: {
          orderBy: { versionNo: "desc" },
          take: 1,
          select: {
            id: true,
            versionNo: true,
            status: true,
            grandTotal: true,
            sentAt: true,
            validUntil: true,
            region: { select: { nameAr: true } },
          },
        },
      },
    }),
  ]);
  return {
    total,
    pageSize: PAGE_SIZE,
    rows: rows
      .filter((r) => r.versions[0])
      .map((r) => {
        const v = r.versions[0]!;
        return {
          id: r.id,
          number: r.number,
          title: r.title,
          clientName: r.client?.name ?? null,
          versionNo: v.versionNo,
          versionId: v.id,
          status: v.status,
          grandTotal: v.grandTotal.toFixed(2),
          regionName: v.region.nameAr,
          updatedAt: r.updatedAt.toISOString(),
          sentAt: v.sentAt?.toISOString() ?? null,
          validUntil: v.validUntil ? dateOnly(v.validUntil) : null,
        };
      }),
  };
}

export async function listTemplates(ctx: Ctx) {
  assertCan(ctx, "estimate.view");
  const rows = await db.estimate.findMany({
    where: { kind: "TEMPLATE" },
    orderBy: { title: "asc" },
    select: {
      id: true,
      title: true,
      createdAt: true,
      versions: {
        take: 1,
        orderBy: { versionNo: "desc" },
        select: { id: true, grandTotal: true, _count: { select: { lines: true } } },
      },
    },
  });
  return rows.map((t) => ({
    id: t.id,
    title: t.title,
    versionId: t.versions[0]?.id ?? null,
    lines: t.versions[0]?._count.lines ?? 0,
    grandTotal: t.versions[0]?.grandTotal.toFixed(2) ?? "0.00",
  }));
}

export async function versionIdFor(ctx: Ctx, estimateId: string, versionNo: number) {
  assertCan(ctx, "estimate.view");
  const v = await db.estimateVersion.findUnique({
    where: { estimateId_versionNo: { estimateId, versionNo } },
    select: { id: true },
  });
  return v?.id ?? null;
}

export async function latestVersionNo(ctx: Ctx, estimateId: string) {
  assertCan(ctx, "estimate.view");
  const v = await db.estimateVersion.findFirst({
    where: { estimateId },
    orderBy: { versionNo: "desc" },
    select: { versionNo: true },
  });
  return v?.versionNo ?? null;
}

export interface EditorLine {
  id: string;
  sectionId: string;
  catalogItemId: string | null;
  description: string;
  unitCode: string;
  unitName: string;
  qty: string;
  /** internal only */
  materialUnitCost: string | null;
  laborUnitCost: string | null;
  /** internal only (computed = materials + labour cost) */
  computedUnitPrice: string | null;
  overrideUnitPrice: string | null;
  overrideReason: string | null;
  overridden: boolean;
  unitPrice: string;
  lineTotal: string;
  contractorId: string | null;
  contractorName: string | null;
  contractorArchived: boolean;
  clientSuppliedMaterials: boolean;
  clientNote: string | null;
  missingPrice: boolean;
  missingLabor: boolean;
  pricingMode: "BOM_PLUS_LABOR" | "FIXED";
  isCustom: boolean;
  /** The quantity follows the take-off, unless it was typed over (`qtyManual`). */
  measured: boolean;
  qtyManual: boolean;
  /** internal only: where the quantity or price came from. */
  basis: string | null;
  /** What the client pays for this line's materials himself (not part of the estimate's total). */
  clientMaterialsCost: string;
  /** That figure comes from the client's papers, so it is not typed here. */
  materialsFromPapers: boolean;
}

export type EditorDto = NonNullable<Awaited<ReturnType<typeof getEditor>>>;

export async function getEditor(ctx: Ctx, versionId: string) {
  assertCan(ctx, "estimate.view");
  const internal = can(ctx, "estimate.viewInternalCosts");
  const v = await db.estimateVersion.findUnique({
    where: { id: versionId },
    include: {
      estimate: {
        select: {
          id: true,
          number: true,
          title: true,
          kind: true,
          areaM2: true,
          client: { select: { id: true, name: true, code: true } },
          _count: { select: { versions: { where: { sentAt: { not: null } } } } },
        },
      },
      region: { select: { id: true, nameAr: true } },
      sections: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
      lines: {
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        include: { contractor: { select: { name: true, isActive: true } } },
      },
      decisionEvidence: { select: { id: true, fileName: true, mime: true } },
      paymentTerms: { orderBy: { sortOrder: "asc" } },
      photos: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
      measureSheets: { where: { rows: { some: {} } }, select: { id: true } },
      _count: { select: { rooms: true } },
    },
  });
  if (!v) return null;
  const versions = await db.estimateVersion.findMany({
    where: { estimateId: v.estimateId },
    orderBy: { versionNo: "asc" },
    select: { id: true, versionNo: true, status: true, sentAt: true },
  });
  const units = new Map(
    (await db.unit.findMany({ select: { code: true, nameAr: true } })).map((u) => [u.code, u.nameAr]),
  );
  const papers = new Set(
    (
      await db.clientPurchaseLine.findMany({
        where: { lineKey: { not: null }, purchase: { estimateId: v.estimateId, state: "COUNTED" } },
        distinct: ["lineKey"],
        select: { lineKey: true },
      })
    ).map((x) => x.lineKey),
  );
  // a rule with nothing to measure from yet says nothing about the quantity
  const sheets = new Set(v.measureSheets.map((s) => s.id));
  const measured = (l: (typeof v.lines)[number]) =>
    l.takeoffMeasure !== null &&
    (l.takeoffMeasure === "SHEET"
      ? sheets.has(l.measureSheetId!)
      : l.takeoffMeasure === "UNIT_AREA"
        ? v.estimate.areaM2 !== null
        : v._count.rooms > 0);
  const line = (l: (typeof v.lines)[number]): EditorLine => {
    const unitPrice = l.overrideUnitPrice ?? l.computedUnitPrice;
    return {
      id: l.id,
      sectionId: l.sectionId,
      catalogItemId: l.catalogItemId,
      description: l.descriptionSnapshotAr,
      unitCode: l.unitSnapshot,
      unitName: units.get(l.unitSnapshot) ?? l.unitSnapshot,
      qty: l.qty.toString(),
      materialUnitCost: internal ? l.materialUnitCostSnapshot.toFixed(4) : null,
      laborUnitCost: internal ? l.laborUnitCostSnapshot.toFixed(4) : null,
      computedUnitPrice: internal ? l.computedUnitPrice.toFixed(4) : null,
      overrideUnitPrice: internal ? (l.overrideUnitPrice?.toFixed(4) ?? null) : null,
      overrideReason: internal ? l.overrideReason : null,
      overridden: l.overrideUnitPrice !== null,
      unitPrice: unitPrice.toFixed(4),
      lineTotal: l.lineTotal.toFixed(2),
      contractorId: internal ? l.contractorId : null,
      contractorName: internal ? (l.contractor?.name ?? null) : null,
      contractorArchived: internal && l.contractor?.isActive === false,
      clientSuppliedMaterials: l.clientSuppliedMaterials,
      clientNote: l.clientNote,
      missingPrice: l.missingPrice && l.overrideUnitPrice === null,
      missingLabor: !!l.catalogItemId && l.pricingModeSnapshot !== "FIXED" && !l.laborRateId,
      pricingMode: l.pricingModeSnapshot,
      isCustom: !l.catalogItemId,
      measured: measured(l),
      qtyManual: measured(l) && l.qtyManual,
      basis: internal ? l.basis : null,
      clientMaterialsCost: l.clientMaterialsCost.toFixed(2),
      materialsFromPapers: papers.has(l.lineKey ?? l.id),
    };
  };
  const amounts = v.paymentTerms.length
    ? splitByPercents(
        v.grandTotal,
        v.paymentTerms.map((t) => t.percent),
      )
    : [];
  return {
    internal,
    estimate: {
      id: v.estimate.id,
      number: v.estimate.number,
      title: v.estimate.title,
      kind: v.estimate.kind,
      areaM2: v.estimate.areaM2?.toString() ?? null,
      client: v.estimate.client,
      /** Sent to this client already: the draft can't change it (copy to a new estimate instead). */
      clientFixed: !!v.estimate.client && v.estimate._count.versions > 0,
    },
    version: {
      id: v.id,
      versionNo: v.versionNo,
      status: v.status,
      region: v.region,
      priceListAsOf: dateOnly(v.priceListAsOf),
      supervisionPct: v.supervisionPct.toString(),
      discountAmount: v.discountAmount.toFixed(2),
      discountReason: v.discountReason,
      discountReasonOnPdf: v.discountReasonOnPdf,
      taxPct: v.taxPct.toString(),
      subtotalMaterials: internal ? v.subtotalMaterials.toFixed(2) : null,
      subtotalLabor: internal ? v.subtotalLabor.toFixed(2) : null,
      directCost: v.directCost.toFixed(2),
      supervisionAmount: v.supervisionAmount.toFixed(2),
      taxAmount: v.taxAmount.toFixed(2),
      grandTotal: v.grandTotal.toFixed(2),
      clientMaterialsTotal: v.clientMaterialsTotal.toFixed(2),
      superviseClientMaterials: v.superviseClientMaterials,
      finishingCost: finishingCost(v.grandTotal, v.clientMaterialsTotal).toFixed(2),
      hasRooms: v._count.rooms > 0,
      hasSheets: v.measureSheets.length > 0,
      validUntil: v.validUntil ? dateOnly(v.validUntil) : null,
      /** Past its validity date: it can no longer be accepted; a new version is the way out. */
      expired:
        v.status === "EXPIRED" || (v.status === "SENT" && !!v.validUntil && dateOnly(v.validUntil) < todayCairo()),
      notes: v.notes,
      terms: v.terms,
      editRevision: v.editRevision,
      submittedAt: v.submittedAt?.toISOString() ?? null,
      sentAt: v.sentAt?.toISOString() ?? null,
      acceptedAt: v.acceptedAt?.toISOString() ?? null,
      rejectedAt: v.rejectedAt?.toISOString() ?? null,
      rejectedReason: v.rejectedReason,
      decisionChannel: v.decisionChannel,
      contentHash: v.contentHash,
    },
    versions: versions.map((x) => ({
      id: x.id,
      versionNo: x.versionNo,
      status: x.status,
      sentAt: x.sentAt?.toISOString() ?? null,
    })),
    decision: await decisionOf(v),
    sections: v.sections.map((s) => ({
      id: s.id,
      titleAr: s.titleAr,
      subtotal: s.subtotal.toFixed(2),
      lines: v.lines.filter((l) => l.sectionId === s.id).map(line),
    })),
    /** Printed in the client's document: the cover (no section) first, then each section's. */
    photos: [null, ...v.sections.map((s) => s.id)].flatMap((sectionId) =>
      v.photos
        .filter((p) => p.sectionId === sectionId)
        .map((p) => ({ id: p.id, sectionId, assetId: p.assetId, caption: p.captionAr })),
    ),
    paymentTerms: v.paymentTerms.map((t, i) => ({
      id: t.id,
      label: t.label,
      percent: t.percent.toString(),
      amount: amounts[i]?.toFixed(2) ?? "0.00",
    })),
    margin: internal
      ? (() => {
          const m = estimateMargin(
            v.lines.map((l) => ({
              qty: l.qty,
              materialUnitCost: l.materialUnitCostSnapshot,
              laborUnitCost: l.laborUnitCostSnapshot,
              clientSuppliedMaterials: l.clientSuppliedMaterials,
            })),
            { grandTotal: v.grandTotal, taxAmount: v.taxAmount },
          );
          return { cost: m.cost.toFixed(2), margin: m.margin.toFixed(2), marginPct: m.marginPct.toFixed(2) };
        })()
      : null,
  };
}

/** Clients for the estimate header picker. */
export async function clientOptions(ctx: Ctx, q?: string) {
  assertCan(ctx, "estimate.view");
  const and = await Promise.all(wordsOf(q ?? "").map(async (w) => ({ id: { in: await idsMatching("Client", w) } })));
  return db.client.findMany({
    where: and.length ? { AND: and } : {},
    orderBy: { name: "asc" },
    take: 20,
    select: { id: true, name: true, code: true, phone: true },
  });
}

export async function clientOption(ctx: Ctx, id: string) {
  assertCan(ctx, "estimate.view");
  const c = await db.client.findUnique({ where: { id }, select: { id: true, name: true, code: true } });
  return c ? { id: c.id, label: c.name, hint: c.code } : undefined;
}

/** Estimates to copy from: the id is the latest version's. */
export interface CopyOption {
  id: string;
  label: string;
  hint: string;
  title: string;
  clientId: string | null;
  regionId: string;
  areaM2: string | null;
}

async function copyOptionsWhere(where: Prisma.EstimateWhereInput): Promise<CopyOption[]> {
  const rows = await db.estimate.findMany({
    where: { kind: "ESTIMATE", ...where },
    orderBy: { updatedAt: "desc" },
    take: 20,
    select: {
      title: true,
      number: true,
      areaM2: true,
      clientId: true,
      client: { select: { name: true } },
      versions: { orderBy: { versionNo: "desc" }, take: 1, select: { id: true, regionId: true } },
    },
  });
  return rows.flatMap((e) =>
    e.versions[0]
      ? [
          {
            id: e.versions[0].id,
            label: e.title,
            hint: [e.number, e.client?.name].filter(Boolean).join(" · "),
            title: e.title,
            clientId: e.clientId,
            regionId: e.versions[0].regionId,
            areaM2: e.areaM2?.toString() ?? null,
          },
        ]
      : [],
  );
}

export async function estimateOptions(ctx: Ctx, q?: string) {
  assertCan(ctx, "estimate.view");
  return copyOptionsWhere(q?.trim() ? { AND: await searchWords(q) } : {});
}

/** The option for "copy this one to a new estimate" (`versionId` = the version open in the editor). */
export async function copyOption(ctx: Ctx, versionId: string): Promise<CopyOption | undefined> {
  assertCan(ctx, "estimate.view");
  const v = await db.estimateVersion.findUnique({
    where: { id: versionId },
    select: { estimateId: true, regionId: true },
  });
  if (!v) return undefined;
  const [o] = await copyOptionsWhere({ id: v.estimateId });
  return o ? { ...o, id: versionId, regionId: v.regionId } : undefined;
}

/** How and when the client answered, for the version page. */
async function decisionOf(v: {
  acceptedAt: Date | null;
  rejectedAt: Date | null;
  rejectedReason: string | null;
  decisionNote: string | null;
  decisionChannel: string | null;
  decidedById: string | null;
  decisionEvidence: { id: string; fileName: string | null; mime: string } | null;
}) {
  const at = v.acceptedAt ?? v.rejectedAt;
  if (!at) return null;
  const by = v.decidedById ? await db.user.findUnique({ where: { id: v.decidedById }, select: { name: true } }) : null;
  const e = v.decisionEvidence;
  return {
    at: at.toISOString(),
    accepted: !!v.acceptedAt,
    by: by?.name ?? null,
    channel: v.decisionChannel,
    note: v.acceptedAt ? v.decisionNote : v.rejectedReason,
    evidence: e ? { id: e.id, name: e.fileName, image: e.mime.startsWith("image/") } : null,
  };
}

export const isZero = (x: string) => D(x).isZero();
