/**
 * contentHash of a version: sha256 over a canonical JSON of everything a sent version freezes. Decimals are
 * written at their column scale and rows sorted by (sortOrder, id), so formatting or row order never changes it.
 */
import { createHash } from "node:crypto";
import { D, type DecimalLike } from "@/lib/money";

const fx = (v: DecimalLike | null | undefined, dp: number) => (v === null || v === undefined ? null : D(v).toFixed(dp));
const byOrder = <T extends { sortOrder: number; id: string }>(a: T, b: T) =>
  a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : 1);

export interface SnapshotInput {
  header: {
    regionId: string;
    priceListAsOf: string;
    supervisionPct: DecimalLike;
    discountAmount: DecimalLike;
    discountReason: string | null;
    discountReasonOnPdf?: boolean;
    taxPct: DecimalLike;
    subtotalMaterials: DecimalLike;
    subtotalLabor: DecimalLike;
    directCost: DecimalLike;
    supervisionAmount: DecimalLike;
    taxAmount: DecimalLike;
    grandTotal: DecimalLike;
    notes: string | null;
    terms: string | null;
  };
  sections: { id: string; titleAr: string; sortOrder: number; subtotal: DecimalLike }[];
  lines: {
    id: string;
    sectionId: string;
    sortOrder: number;
    catalogItemId: string | null;
    catalogItemRevision: number | null;
    descriptionSnapshotAr: string;
    unitSnapshot: string;
    pricingModeSnapshot: string;
    qty: DecimalLike;
    contractorId: string | null;
    laborRateId: string | null;
    laborUnitCostSnapshot: DecimalLike;
    materialUnitCostSnapshot: DecimalLike;
    computedUnitPrice: DecimalLike;
    overrideUnitPrice: DecimalLike | null;
    overrideReason: string | null;
    lineTotal: DecimalLike;
    clientSuppliedMaterials: boolean;
    /** The client's "ملاحظات" column (printed on the client PDF). */
    clientNote?: string | null;
    components: {
      id: string;
      materialId: string;
      qtyPerUnit: DecimalLike;
      wastePct: DecimalLike;
      unitPriceSnapshot: DecimalLike;
      materialPriceId: string | null;
    }[];
  }[];
  terms: { id: string; label: string; percent: DecimalLike; sortOrder: number }[];
  /** Document snapshot (title, area, region, bill-to) — present for sent versions. */
  document?: Record<string, string | null>;
}

export function contentHashOf(s: SnapshotInput): string {
  const h = s.header;
  const canonical = {
    header: {
      regionId: h.regionId,
      priceListAsOf: h.priceListAsOf,
      supervisionPct: fx(h.supervisionPct, 3),
      discountAmount: fx(h.discountAmount, 2),
      discountReason: h.discountReason,
      // only when set: the hashes of versions sent before the column existed stay the same
      ...(h.discountReasonOnPdf ? { discountReasonOnPdf: true } : {}),
      taxPct: fx(h.taxPct, 3),
      subtotalMaterials: fx(h.subtotalMaterials, 2),
      subtotalLabor: fx(h.subtotalLabor, 2),
      directCost: fx(h.directCost, 2),
      supervisionAmount: fx(h.supervisionAmount, 2),
      taxAmount: fx(h.taxAmount, 2),
      grandTotal: fx(h.grandTotal, 2),
      notes: h.notes,
      terms: h.terms,
    },
    sections: [...s.sections].sort(byOrder).map((x) => [x.id, x.titleAr, fx(x.subtotal, 2)]),
    lines: [...s.lines].sort(byOrder).map((l) => [
      l.id,
      l.sectionId,
      l.catalogItemId,
      l.catalogItemRevision,
      l.descriptionSnapshotAr,
      l.unitSnapshot,
      l.pricingModeSnapshot,
      fx(l.qty, 3),
      l.contractorId,
      l.laborRateId,
      fx(l.laborUnitCostSnapshot, 4),
      fx(l.materialUnitCostSnapshot, 4),
      fx(l.computedUnitPrice, 4),
      fx(l.overrideUnitPrice, 4),
      l.overrideReason,
      fx(l.lineTotal, 2),
      l.clientSuppliedMaterials,
      [...l.components]
        .sort((a, b) => (a.materialId < b.materialId ? -1 : a.materialId > b.materialId ? 1 : 0))
        .map((c) => [
          c.materialId,
          fx(c.qtyPerUnit, 6),
          fx(c.wastePct, 3),
          fx(c.unitPriceSnapshot, 4),
          c.materialPriceId,
        ]),
      // appended only when set, so versions sent before the note existed keep their hash
      ...(l.clientNote ? [l.clientNote] : []),
    ]),
    terms: [...s.terms].sort(byOrder).map((t) => [t.label, fx(t.percent, 3)]),
    ...(s.document ? { document: s.document } : {}),
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
