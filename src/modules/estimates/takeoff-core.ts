/**
 * The take-off inside a transaction: writes the measured quantity of every linked line. Called by the services that
 * change what a quantity is measured from (rooms, measure sheets, rules, the apartment's area); the caller recomputes
 * the totals.
 */
import "server-only";
import type { Tx } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { Validation } from "@/lib/errors";
import { componentLine, D, ZERO, type Decimal, type DecimalLike } from "@/lib/money";
import {
  MEASURED_UNITS,
  sheetQty,
  takeoffQty,
  type LineMeasure,
  type RoomKind,
  type RoomSize,
  type Rule,
} from "./takeoff";

export interface LineRule {
  takeoffMeasure: LineMeasure | null;
  measureSheetId: string | null;
  takeoffRooms: RoomKind[];
  takeoffRoomNames: string[];
  takeoffFactor: Decimal;
  takeoffExtra: Decimal;
  qtyManual: boolean;
}

type Source = Pick<LineRule, "takeoffMeasure" | "measureSheetId">;

/** The stored take-off of a line, for copying it (into another version its sheet has another id). */
export const ruleOf = (l: LineRule): LineRule => ({
  takeoffMeasure: l.takeoffMeasure,
  measureSheetId: l.measureSheetId,
  takeoffRooms: l.takeoffRooms,
  takeoffRoomNames: l.takeoffRoomNames,
  takeoffFactor: l.takeoffFactor,
  takeoffExtra: l.takeoffExtra,
  qtyManual: l.qtyManual,
});

const asRule = (l: Omit<LineRule, "qtyManual"> & { takeoffMeasure: LineMeasure }): Rule => ({
  measure: l.takeoffMeasure,
  sheet: l.measureSheetId,
  rooms: l.takeoffRooms,
  names: l.takeoffRoomNames,
  factor: l.takeoffFactor,
  extra: l.takeoffExtra,
});

/** `unitArea`: of the apartment the figures were taken from, when a copy already says another. */
async function measured(tx: Tx, versionId: string, unitArea?: Decimal | null) {
  const v = await tx.estimateVersion.findUniqueOrThrow({
    where: { id: versionId },
    select: {
      waterproofUpstand: true,
      estimate: { select: { areaM2: true } },
      rooms: { include: { openings: true } },
      measureSheets: { include: { rows: true } },
    },
  });
  const rooms: RoomSize[] = v.rooms;
  const sheets = new Map(v.measureSheets.filter((s) => s.rows.length).map((s) => [s.id, sheetQty(s.rows, s.unitCode)]));
  const at = {
    upstand: v.waterproofUpstand,
    unitArea: unitArea === undefined ? v.estimate.areaM2 : unitArea,
    sheets,
  };
  const gives = (l: Source) =>
    l.takeoffMeasure === "SHEET"
      ? sheets.has(l.measureSheetId ?? "")
      : l.takeoffMeasure === "UNIT_AREA"
        ? at.unitArea !== null
        : rooms.length > 0;
  return {
    gives,
    /** Null while there is nothing to measure it from yet: the line keeps the quantity it has. */
    qty: (rule: Rule) => {
      if (!gives({ takeoffMeasure: rule.measure, measureSheetId: rule.sheet ?? null })) return null;
      const qty = takeoffQty(rule, rooms, at);
      if (qty.gte(MAX_QTY)) throw tooLarge();
      return qty;
    },
  };
}

/** What the columns hold; figures that multiply past them are a slip of the keyboard, not an error of the server. */
const MAX_QTY = "100000000000";
export const MAX_MONEY = "1000000000000";
const tooLarge = () => Validation("الكمية أكبر من المسموح", [{ message: "QTY_TOO_LARGE" }]);

/** What a quantity of a line takes of one of its materials. */
export function materialFor(qty: DecimalLike, c: Parameters<typeof componentLine>[1]) {
  const m = componentLine(qty, c);
  if (m.totalQty.gte(MAX_QTY) || m.totalCost.gte(MAX_MONEY)) throw tooLarge();
  return m;
}

/**
 * What typing a quantity means for a line: beside a measured one it is the person's own figure, which the take-off
 * leaves alone from then on. Before there are rooms it only fills the line until they are entered.
 */
export async function typedOver(tx: Tx, versionId: string) {
  const { gives } = await measured(tx, versionId);
  return (l: Source) => (l.takeoffMeasure && gives(l) ? { qtyManual: true } : {});
}

/** A quantity of zero keeps an estimate from being sent until somebody measures or types it. */
async function zero(tx: Tx, where: Prisma.EstimateLineWhereInput) {
  await tx.estimateLine.updateMany({ where, data: { qty: 0, qtyManual: false } });
  await tx.estimateLineComponent.updateMany({ where: { line: where }, data: { totalQty: 0, totalCost: 0 } });
}

/**
 * Takes one apartment's own measuring out of a copied version, for another: no rooms (they are drawn on the client's
 * cover), empty sheets still tied to their lines, and zero where they gave the quantity, typed over by hand or not.
 * `extras`: also what was added to a line for a corner of it; on a template they are typed for every apartment.
 */
export async function forgetApartment(tx: Tx, versionId: string, of: { extras: boolean; unitArea: Decimal | null }) {
  const lines = await measuredLines(tx, versionId, { unitArea: of.unitArea, typedOver: true });
  await tx.estimateRoom.deleteMany({ where: { versionId } });
  await tx.estimateMeasureRow.deleteMany({ where: { sheet: { versionId } } });
  if (of.extras) await tx.estimateLine.updateMany({ where: { versionId }, data: { takeoffExtra: 0 } });
  if (lines.size) await zero(tx, { versionId, id: { in: [...lines] } });
}

/**
 * Zero for every metre and for whatever a rule measures (the doors of the rooms), before a file measures the apartment.
 * Counts and lump sums that no rule gives are the office's usual ones.
 */
export const zeroMeasured = (tx: Tx, versionId: string) =>
  zero(tx, { versionId, OR: [{ unitSnapshot: { in: MEASURED_UNITS } }, { takeoffMeasure: { not: null } }] });

/**
 * The lines the take-off gives their quantity now, for `applyTakeoff` after what they are measured from has changed;
 * with `typedOver`, also those it would give if a person had not typed another.
 */
export async function measuredLines(
  tx: Tx,
  versionId: string,
  { unitArea, typedOver = false }: { unitArea?: Decimal | null; typedOver?: boolean } = {},
): Promise<Set<string>> {
  const lines = await tx.estimateLine.findMany({
    where: { versionId, takeoffMeasure: { not: null }, ...(typedOver ? {} : { qtyManual: false }) },
    select: { id: true, takeoffMeasure: true, measureSheetId: true, qtyManual: true },
  });
  if (!lines.length) return new Set();
  const { gives } = await measured(tx, versionId, unitArea);
  // a figure typed over a measured one stays one, also when the rooms are gone since
  return new Set(lines.filter((l) => l.qtyManual || gives(l)).map((l) => l.id));
}

/**
 * Writes the measured quantity of the version's linked lines (not the ones typed by hand). One with nothing to measure
 * it from yet keeps its quantity; one that was measured `before` and has lost its rooms or its sheet goes to zero.
 */
export async function applyTakeoff(tx: Tx, versionId: string, before: ReadonlySet<string> = new Set()) {
  const lines = await tx.estimateLine.findMany({
    where: { versionId, takeoffMeasure: { not: null }, qtyManual: false },
    orderBy: { id: "asc" },
    include: { components: true },
  });
  if (!lines.length) return { changed: 0 };
  const m = await measured(tx, versionId);
  let changed = 0;
  for (const l of lines) {
    const qty = m.qty(asRule({ ...l, takeoffMeasure: l.takeoffMeasure! })) ?? (before.has(l.id) ? ZERO : null);
    if (!qty || qty.eq(l.qty)) continue;
    await tx.estimateLine.update({ where: { id: l.id }, data: { qty } });
    for (const c of l.components)
      await tx.estimateLineComponent.update({
        where: { id: c.id },
        data: materialFor(qty, { qtyPerUnit: c.qtyPerUnit, wastePct: c.wastePct, unitPrice: c.unitPriceSnapshot }),
      });
    changed++;
  }
  return { changed };
}

/** The usual take-off of a catalog item for a new line: its fields, and the quantity the version's rooms give it. */
export async function itemRule(tx: Tx, versionId: string, catalogItemId: string) {
  const item = await tx.catalogItem.findUnique({
    where: { id: catalogItemId },
    select: { takeoffMeasure: true, takeoffRooms: true, takeoffFactor: true },
  });
  if (!item?.takeoffMeasure) return { data: null, qty: null };
  const data = {
    ...item,
    takeoffMeasure: item.takeoffMeasure,
    takeoffRoomNames: [],
    measureSheetId: null,
    takeoffExtra: D("0"),
  };
  const qty = (await measured(tx, versionId)).qty(asRule(data));
  return { data, qty: qty && qty.gt(0) ? qty.toString() : null };
}
