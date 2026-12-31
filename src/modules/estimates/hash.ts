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
    clientMaterialsTotal?: DecimalLike;
    superviseClientMaterials?: boolean;
    waterproofUpstand?: DecimalLike;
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
    basis?: string | null;
    takeoffMeasure?: string | null;
    measureSheetId?: string | null;
    takeoffRooms?: string[];
    takeoffRoomNames?: string[];
    takeoffFactor?: DecimalLike;
    takeoffExtra?: DecimalLike;
    qtyManual?: boolean;
    clientMaterialsCost?: DecimalLike;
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
  /** The rooms and sheets the quantities were measured from. */
  rooms?: SnapshotRoom[];
  sheets?: SnapshotSheet[];
  /** The pictures printed in it. */
  photos?: { id: string; sortOrder: number; sectionId: string | null; assetId: string; captionAr: string | null }[];
  /** Document snapshot (title, area, region, bill-to) — present for sent versions. */
  document?: Record<string, string | null>;
}

export interface SnapshotRoom {
  id: string;
  sortOrder: number;
  nameAr: string;
  kind: string;
  count: number;
  floors: number;
  length: DecimalLike | null;
  width: DecimalLike | null;
  height: DecimalLike | null;
  tileHeight: DecimalLike | null;
  floorArea: DecimalLike | null;
  perimeter: DecimalLike | null;
  ceilingDrop: DecimalLike;
  doorCount: number;
  doorWidth: DecimalLike;
  doorHeight: DecimalLike;
  windowCount: number;
  windowWidth: DecimalLike;
  windowHeight: DecimalLike;
  lightPoints: number;
  socketPoints: number;
  waterPoints: number;
  acUnits: number;
  level: string | null;
  waterproofHeight: DecimalLike | null;
  wallExtra: DecimalLike;
  openings: {
    id: string;
    sortOrder: number;
    kind: string;
    count: number;
    width: DecimalLike;
    height: DecimalLike;
  }[];
}

export interface SnapshotSheet {
  id: string;
  sortOrder: number;
  nameAr: string;
  unitCode: string;
  rows: {
    id: string;
    sortOrder: number;
    place: string | null;
    label: string | null;
    deduct: boolean;
    count: DecimalLike | null;
    length: DecimalLike | null;
    width: DecimalLike | null;
    height: DecimalLike | null;
  }[];
}

const positive = (v: DecimalLike | null | undefined) => v !== null && v !== undefined && D(v).gt(0);

/** A line's take-off, basis and client materials, only what is set: a line without them hashes as it always did. */
function lineExtras(l: SnapshotInput["lines"][number]) {
  const x = {
    ...(l.basis ? { basis: l.basis } : {}),
    ...(l.takeoffMeasure
      ? {
          takeoff: [
            l.takeoffMeasure,
            [...(l.takeoffRooms ?? [])].sort(),
            fx(l.takeoffFactor, 4),
            fx(l.takeoffExtra, 3),
            !!l.qtyManual,
            ...(l.measureSheetId ? [l.measureSheetId] : []),
            ...(l.takeoffRoomNames?.length ? [[...l.takeoffRoomNames].sort()] : []),
          ],
        }
      : {}),
    ...(positive(l.clientMaterialsCost) ? { clientMaterials: fx(l.clientMaterialsCost, 2) } : {}),
  };
  return Object.keys(x).length ? [x] : [];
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
      ...(positive(h.clientMaterialsTotal) ? { clientMaterialsTotal: fx(h.clientMaterialsTotal, 2) } : {}),
      ...(h.superviseClientMaterials ? { superviseClientMaterials: true } : {}),
      ...(s.rooms?.length ? { waterproofUpstand: fx(h.waterproofUpstand, 3) } : {}),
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
      ...lineExtras(l),
    ]),
    terms: [...s.terms].sort(byOrder).map((t) => [t.label, fx(t.percent, 3)]),
    ...(s.rooms?.length
      ? {
          rooms: [...s.rooms]
            .sort(byOrder)
            .map((r) => [
              r.nameAr,
              r.kind,
              r.count,
              ...[r.length, r.width, r.height, r.tileHeight, r.floorArea, r.perimeter, r.ceilingDrop].map((v) =>
                fx(v, 3),
              ),
              r.doorCount,
              fx(r.doorWidth, 3),
              fx(r.doorHeight, 3),
              r.windowCount,
              fx(r.windowWidth, 3),
              fx(r.windowHeight, 3),
              r.lightPoints,
              r.socketPoints,
              r.waterPoints,
              r.acUnits,
              r.level,
              fx(r.waterproofHeight, 3),
              fx(r.wallExtra, 3),
              [...r.openings].sort(byOrder).map((o) => [o.kind, o.count, fx(o.width, 3), fx(o.height, 3)]),
              r.floors,
            ]),
        }
      : {}),
    ...(s.sheets?.length
      ? {
          sheets: [...s.sheets]
            .sort(byOrder)
            .map((x) => [
              x.id,
              x.nameAr,
              x.unitCode,
              [...x.rows]
                .sort(byOrder)
                .map((r) => [
                  r.place,
                  r.label,
                  r.deduct,
                  ...[r.count, r.length, r.width, r.height].map((v) => fx(v, 3)),
                ]),
            ]),
        }
      : {}),
    ...(s.photos?.length
      ? { photos: [...s.photos].sort(byOrder).map((p) => [p.sectionId, p.assetId, p.captionAr]) }
      : {}),
    ...(s.document ? { document: s.document } : {}),
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
