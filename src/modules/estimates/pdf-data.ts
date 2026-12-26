/**
 * PDF data for an estimate version, read ONLY from the stored snapshot rows (a sent version's PDF never reads live
 * prices). Client variants are whitelisted: no cost split, labour, contractor or margin fields exist in them.
 */
import type { db as Db, Tx } from "@/lib/db";
import { bomRollup, D, estimateMargin, splitByPercents } from "@/lib/money";
import { dateOnly, todayCairo, workDateOf } from "@/lib/time";
import { getSettings } from "@/modules/settings/service";
import { companyInfo } from "@/pdf/company";
import type { PdfVariant } from "./schema";

export interface PdfLine {
  n: number;
  note?: string | null;
  description: string;
  unit: string;
  qty: string;
  unitPrice: string;
  lineTotal: string;
  internal?: {
    materialUnitCost: string;
    laborUnitCost: string;
    contractor: string | null;
    overrideReason: string | null;
  };
}

export interface EstimatePdfData {
  variant: PdfVariant;
  draft: boolean;
  company: { name: string; address: string; phone: string };
  estimate: {
    number: string | null;
    title: string;
    versionNo: number;
    date: string;
    validUntil: string | null;
    region: string;
    areaM2: string | null;
    client: { name: string; phone: string | null; address: string | null } | null;
  };
  sections: { titleAr: string; subtotal: string; lines: PdfLine[] }[];
  totals: {
    directCost: string;
    supervisionPct: string;
    supervisionAmount: string;
    discount: string;
    discountReason: string | null;
    taxAmount: string;
    grandTotal: string;
    internal?: { subtotalMaterials: string; subtotalLabor: string; cost: string; margin: string; marginPct: string };
  };
  paymentTerms: { label: string; percent: string; amount: string }[];
  termsText: string | null;
  footerNote: string | null;
  notes: string | null;
  materials: { name: string; unit: string; qty: string }[];
}

export async function buildEstimatePdfData(
  client: Tx | typeof Db,
  versionId: string,
  variant: PdfVariant,
): Promise<EstimatePdfData> {
  const v = await client.estimateVersion.findUniqueOrThrow({
    where: { id: versionId },
    include: {
      estimate: { include: { client: { select: { name: true, phone: true, address: true } } } },
      region: { select: { nameAr: true } },
      sections: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
      lines: {
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        include: { contractor: { select: { name: true } }, components: true },
      },
      paymentTerms: { orderBy: { sortOrder: "asc" } },
    },
  });
  const units = new Map(
    (await client.unit.findMany({ select: { code: true, nameAr: true } })).map((u) => [u.code, u.nameAr]),
  );
  const s = await getSettings(client, ["estimate.pdfFooterNote"]);
  const internal = variant === "internal-costing";
  const sections = v.sections.map((sec) => {
    let n = 0; // numbered within each section, as in the company's estimates
    return {
      titleAr: sec.titleAr,
      subtotal: sec.subtotal.toFixed(2),
      lines: v.lines
        .filter((l) => l.sectionId === sec.id)
        .map((l): PdfLine => {
          const base: PdfLine = {
            n: ++n,
            note: l.clientNote,
            description: l.descriptionSnapshotAr,
            unit: units.get(l.unitSnapshot) ?? l.unitSnapshot,
            qty: l.qty.toString(),
            unitPrice: (l.overrideUnitPrice ?? l.computedUnitPrice).toFixed(4),
            lineTotal: l.lineTotal.toFixed(2),
          };
          if (internal)
            base.internal = {
              materialUnitCost: l.materialUnitCostSnapshot.toFixed(4),
              laborUnitCost: l.laborUnitCostSnapshot.toFixed(4),
              contractor: l.contractor?.name ?? null,
              overrideReason: l.overrideReason,
            };
          return base;
        }),
    };
  });
  const amounts = v.paymentTerms.length
    ? splitByPercents(
        v.grandTotal,
        v.paymentTerms.map((t) => t.percent),
      )
    : [];
  const roll = bomRollup(
    v.lines
      .filter((l) => !l.clientSuppliedMaterials)
      .map((l) => ({
        qty: l.qty,
        components: l.components.map((c) => ({
          materialId: c.materialId,
          qtyPerUnit: c.qtyPerUnit,
          wastePct: c.wastePct,
        })),
      })),
  );
  const matInfo = new Map<string, { name: string; unit: string }>();
  for (const l of v.lines)
    for (const c of l.components)
      matInfo.set(c.materialId, { name: c.materialNameSnapshotAr, unit: units.get(c.unitSnapshot) ?? c.unitSnapshot });
  const m = internal
    ? estimateMargin(
        v.lines.map((l) => ({
          qty: l.qty,
          materialUnitCost: l.materialUnitCostSnapshot,
          laborUnitCost: l.laborUnitCostSnapshot,
          clientSuppliedMaterials: l.clientSuppliedMaterials,
        })),
        { grandTotal: v.grandTotal, taxAmount: v.taxAmount },
      )
    : null;
  const sent = !!v.sentAt;
  // the reason is internal: client layouts print it only when staff ticked it
  return {
    variant,
    draft: !sent,
    company: await companyInfo(client),
    estimate: {
      number: v.estimate.number,
      title: sent ? (v.titleSnapshot ?? v.estimate.title) : v.estimate.title,
      versionNo: v.versionNo,
      date: v.sentAt ? workDateOf(v.sentAt) : todayCairo(),
      validUntil: v.validUntil ? dateOnly(v.validUntil) : null,
      region: sent ? (v.regionNameSnapshot ?? v.region.nameAr) : v.region.nameAr,
      areaM2: (sent ? v.areaM2Snapshot : v.estimate.areaM2)?.toString() ?? null,
      client: sent
        ? v.billToNameSnapshot
          ? { name: v.billToNameSnapshot, phone: v.billToPhoneSnapshot, address: v.billToAddressSnapshot }
          : null
        : v.estimate.client
          ? { name: v.estimate.client.name, phone: v.estimate.client.phone, address: v.estimate.client.address }
          : null,
    },
    sections,
    totals: {
      directCost: v.directCost.toFixed(2),
      supervisionPct: D(v.supervisionPct).toString(),
      supervisionAmount: v.supervisionAmount.toFixed(2),
      discount: v.discountAmount.toFixed(2),
      discountReason: internal || v.discountReasonOnPdf ? v.discountReason : null,
      taxAmount: v.taxAmount.toFixed(2),
      grandTotal: v.grandTotal.toFixed(2),
      ...(m
        ? {
            internal: {
              subtotalMaterials: v.subtotalMaterials.toFixed(2),
              subtotalLabor: v.subtotalLabor.toFixed(2),
              cost: m.cost.toFixed(2),
              margin: m.margin.toFixed(2),
              marginPct: m.marginPct.toFixed(2),
            },
          }
        : {}),
    },
    paymentTerms: v.paymentTerms.map((t, i) => ({
      label: t.label,
      percent: t.percent.toString(),
      amount: amounts[i]!.toFixed(2),
    })),
    termsText: v.terms,
    footerNote: String(s["estimate.pdfFooterNote"] ?? "") || null,
    notes: v.notes,
    materials:
      variant === "materials-list" || internal
        ? [...roll.entries()]
            .map(([id, q]) => ({
              name: matInfo.get(id)?.name ?? id,
              unit: matInfo.get(id)?.unit ?? "",
              qty: q.toString(),
            }))
            .sort((a, b) => a.name.localeCompare(b.name, "ar"))
        : [],
  };
}
