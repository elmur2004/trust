/**
 * Estimate reads for staff. `internal` (estimate.viewInternalCosts) controls the cost split, contractors, labour
 * rates and margin; without it the DTO carries prices and totals only. Clients never use this repo (phase 7 portal).
 */
import "server-only";
import { normalizeArabic } from "@/lib/arabic";
import { assertCan, can, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { D, estimateMargin, splitByPercents } from "@/lib/money";
import { dateOnly } from "@/lib/time";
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

export async function listEstimates(
  ctx: Ctx,
  f: ListFilter,
): Promise<{ rows: EstimateListRow[]; total: number; pageSize: number }> {
  assertCan(ctx, "estimate.view");
  const words = f.q ? normalizeArabic(f.q).split(" ").filter(Boolean) : [];
  const where: Prisma.EstimateWhereInput = {
    kind: "ESTIMATE",
    ...(f.clientId ? { clientId: f.clientId } : {}),
    ...(words.length
      ? {
          AND: words.map((w) => ({
            OR: [
              { title: { contains: w, mode: "insensitive" as const } },
              { number: { contains: w.toUpperCase() } },
              { client: { name: { contains: w } } },
            ],
          })),
        }
      : {}),
    ...(f.status ? { versions: { some: { status: f.status } } } : {}),
  };
  const [total, rows] = await Promise.all([
    db.estimate.count({ where }),
    db.estimate.findMany({
      where,
      orderBy: { updatedAt: "desc" },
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
  clientSuppliedMaterials: boolean;
  clientNote: string | null;
  missingPrice: boolean;
  missingLabor: boolean;
  pricingMode: "BOM_PLUS_LABOR" | "FIXED";
  isCustom: boolean;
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
        },
      },
      region: { select: { id: true, nameAr: true } },
      sections: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
      lines: {
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        include: { contractor: { select: { name: true } } },
      },
      paymentTerms: { orderBy: { sortOrder: "asc" } },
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
      clientSuppliedMaterials: l.clientSuppliedMaterials,
      clientNote: l.clientNote,
      missingPrice: l.missingPrice && l.overrideUnitPrice === null,
      missingLabor: !!l.catalogItemId && l.pricingModeSnapshot !== "FIXED" && !l.laborRateId,
      pricingMode: l.pricingModeSnapshot,
      isCustom: !l.catalogItemId,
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
      taxPct: v.taxPct.toString(),
      subtotalMaterials: internal ? v.subtotalMaterials.toFixed(2) : null,
      subtotalLabor: internal ? v.subtotalLabor.toFixed(2) : null,
      directCost: v.directCost.toFixed(2),
      supervisionAmount: v.supervisionAmount.toFixed(2),
      taxAmount: v.taxAmount.toFixed(2),
      grandTotal: v.grandTotal.toFixed(2),
      validUntil: v.validUntil ? dateOnly(v.validUntil) : null,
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
    sections: v.sections.map((s) => ({
      id: s.id,
      titleAr: s.titleAr,
      subtotal: s.subtotal.toFixed(2),
      lines: v.lines.filter((l) => l.sectionId === s.id).map(line),
    })),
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

/** Clients for the estimate header picker (full CRM in phase 3). */
export async function clientOptions(ctx: Ctx, q?: string) {
  assertCan(ctx, "estimate.view");
  const words = q ? normalizeArabic(q).split(" ").filter(Boolean) : [];
  return db.client.findMany({
    where: words.length
      ? {
          AND: words.map((w) => ({
            OR: [{ name: { contains: w } }, { code: { contains: w.toUpperCase() } }, { phone: { contains: w } }],
          })),
        }
      : {},
    orderBy: { name: "asc" },
    take: 20,
    select: { id: true, name: true, code: true, phone: true },
  });
}

export const isZero = (x: string) => D(x).isZero();
