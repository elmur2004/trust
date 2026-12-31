/** Reads for the pages around an estimate version: take-off, comparison of versions. Decimals leave as strings. */
import "server-only";
import { assertCan, can, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { NotFound } from "@/lib/errors";
import { D, finishingCost, type DecimalLike } from "@/lib/money";
import { unitNamer } from "@/modules/catalog/units";
import { compareVersions, type VersionLine } from "./compare";
import { MEASURED_UNITS } from "./takeoff";

const D4 = (x: DecimalLike) => D(x).toFixed(4);
const D2 = (x: DecimalLike) => D(x).toFixed(2);
const text = (v: { toString(): string } | null) => v?.toString() ?? null;

/** What every page of a version shows above its content. */
export async function versionHead(ctx: Ctx, estimateId: string, versionNo: number) {
  assertCan(ctx, "estimate.view");
  const v = await db.estimateVersion.findUnique({
    where: { estimateId_versionNo: { estimateId, versionNo } },
    select: {
      id: true,
      versionNo: true,
      status: true,
      grandTotal: true,
      estimate: {
        select: {
          id: true,
          number: true,
          title: true,
          kind: true,
          clientId: true,
          client: { select: { name: true } },
          versions: { orderBy: { versionNo: "asc" }, select: { id: true, versionNo: true, status: true } },
        },
      },
    },
  });
  if (!v) return null;
  return {
    versionId: v.id,
    versionNo: v.versionNo,
    status: v.status,
    grandTotal: v.grandTotal.toFixed(2),
    estimateId: v.estimate.id,
    number: v.estimate.number,
    title: v.estimate.title,
    clientName: v.estimate.client?.name ?? null,
    clientId: v.estimate.clientId,
    isTemplate: v.estimate.kind === "TEMPLATE",
    versions: v.estimate.versions,
  };
}
export type VersionHead = NonNullable<Awaited<ReturnType<typeof versionHead>>>;

export async function getTakeoff(ctx: Ctx, versionId: string) {
  assertCan(ctx, "estimate.view");
  const v = await db.estimateVersion.findUnique({
    where: { id: versionId },
    select: {
      id: true,
      status: true,
      sentAt: true,
      editRevision: true,
      waterproofUpstand: true,
      areaM2Snapshot: true,
      estimate: { select: { areaM2: true } },
      rooms: {
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        include: { openings: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] } },
      },
      measureSheets: {
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        include: { rows: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] } },
      },
      sections: {
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        select: {
          id: true,
          titleAr: true,
          lines: {
            orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
            select: {
              id: true,
              descriptionSnapshotAr: true,
              unitSnapshot: true,
              qty: true,
              takeoffMeasure: true,
              takeoffRooms: true,
              takeoffRoomNames: true,
              takeoffFactor: true,
              takeoffExtra: true,
              measureSheetId: true,
              qtyManual: true,
            },
          },
        },
      },
    },
  });
  if (!v) throw NotFound("نسخة المقايسة");
  const allUnits = await db.unit.findMany({
    orderBy: { nameAr: "asc" },
    select: { code: true, nameAr: true, isActive: true },
  });
  const unitName = (code: string) => allUnits.find((u) => u.code === code)?.nameAr ?? code;
  const inSheets = new Set(v.measureSheets.map((s) => s.unitCode));
  return {
    versionId: v.id,
    editRevision: v.editRevision,
    editable: v.status === "DRAFT" && can(ctx, "estimate.edit"),
    /** What a sheet can be in: what is measured first, an archived unit only where a sheet has it. */
    units: allUnits
      .filter((u) => u.isActive || inSheets.has(u.code))
      .toSorted((a, b) => Number(MEASURED_UNITS.includes(b.code)) - Number(MEASURED_UNITS.includes(a.code)))
      .map(({ code, nameAr }) => ({ code, nameAr })),
    waterproofUpstand: v.waterproofUpstand.toString(),
    // a sent version was measured with the area it was sent with
    unitArea: text(v.sentAt ? v.areaM2Snapshot : v.estimate.areaM2),
    rooms: v.rooms.map((r) => ({
      id: r.id,
      nameAr: r.nameAr,
      kind: r.kind,
      count: r.count,
      length: text(r.length),
      width: text(r.width),
      height: text(r.height),
      tileHeight: text(r.tileHeight),
      floorArea: text(r.floorArea),
      perimeter: text(r.perimeter),
      ceilingDrop: r.ceilingDrop.toString(),
      doorCount: r.doorCount,
      doorWidth: r.doorWidth.toString(),
      doorHeight: r.doorHeight.toString(),
      windowCount: r.windowCount,
      windowWidth: r.windowWidth.toString(),
      windowHeight: r.windowHeight.toString(),
      lightPoints: r.lightPoints,
      socketPoints: r.socketPoints,
      waterPoints: r.waterPoints,
      acUnits: r.acUnits,
      level: r.level,
      floors: r.floors,
      waterproofHeight: text(r.waterproofHeight),
      wallExtra: r.wallExtra.toString(),
      openings: r.openings.map((o) => ({
        kind: o.kind,
        count: o.count,
        width: o.width.toString(),
        height: o.height.toString(),
      })),
    })),
    sheets: v.measureSheets.map((s) => ({
      id: s.id,
      nameAr: s.nameAr,
      unitCode: s.unitCode,
      rows: s.rows.map((r) => ({
        place: r.place,
        label: r.label,
        deduct: r.deduct,
        count: text(r.count),
        length: text(r.length),
        width: text(r.width),
        height: text(r.height),
      })),
    })),
    sections: v.sections.map((s) => ({
      id: s.id,
      titleAr: s.titleAr,
      lines: s.lines.map((l) => ({
        id: l.id,
        description: l.descriptionSnapshotAr,
        unitCode: l.unitSnapshot,
        unitName: unitName(l.unitSnapshot),
        qty: l.qty.toString(),
        measure: l.takeoffMeasure,
        sheet: l.measureSheetId,
        rooms: l.takeoffRooms,
        names: l.takeoffRoomNames,
        factor: l.takeoffFactor.toString(),
        extra: l.takeoffExtra.toString(),
        manual: l.qtyManual,
      })),
    })),
  };
}
export type TakeoffDto = Awaited<ReturnType<typeof getTakeoff>>;

/** Two versions of one estimate side by side. `basis` is internal text: only for who may see internal costs. */
export async function getComparison(ctx: Ctx, input: { estimateId: string; from: number; to: number }) {
  assertCan(ctx, "estimate.view");
  const internal = can(ctx, "estimate.viewInternalCosts");
  const unitName = await unitNamer();
  const side = async (versionNo: number) => {
    const v = await db.estimateVersion.findUnique({
      where: { estimateId_versionNo: { estimateId: input.estimateId, versionNo } },
      include: {
        sections: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true, titleAr: true } },
        lines: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
      },
    });
    if (!v) throw NotFound("نسخة المقايسة");
    const line = (section: string, l: (typeof v.lines)[number]): VersionLine => ({
      id: l.id,
      key: l.lineKey ?? l.id,
      section,
      description: l.descriptionSnapshotAr,
      unit: unitName(l.unitSnapshot),
      qty: l.qty,
      unitPrice: l.overrideUnitPrice ?? l.computedUnitPrice,
      lineTotal: l.lineTotal,
      basis: internal ? l.basis : null,
    });
    return {
      v,
      lines: v.sections.flatMap((s) => v.lines.filter((l) => l.sectionId === s.id).map((l) => line(s.titleAr, l))),
    };
  };
  const [a, b] = [await side(input.from), await side(input.to)];
  const c = compareVersions({ ...a.v, lines: a.lines }, { ...b.v, lines: b.lines });
  const cell = (l: VersionLine | null) =>
    l
      ? { qty: l.qty.toString(), unitPrice: D4(l.unitPrice), total: D2(l.lineTotal) }
      : { qty: null, unitPrice: null, total: null };
  const head = (x: typeof a) => ({
    versionNo: x.v.versionNo,
    directCost: x.v.directCost.toFixed(2),
    supervisionPct: x.v.supervisionPct.toString(),
    supervisionAmount: x.v.supervisionAmount.toFixed(2),
    discountAmount: x.v.discountAmount.toFixed(2),
    taxAmount: x.v.taxAmount.toFixed(2),
    grandTotal: x.v.grandTotal.toFixed(2),
    clientMaterialsTotal: x.v.clientMaterialsTotal.toFixed(2),
    finishingCost: finishingCost(x.v.grandTotal, x.v.clientMaterialsTotal).toFixed(2),
  });
  return {
    internal,
    before: head(a),
    after: head(b),
    rows: c.rows.map((r) => ({
      id: (r.after ?? r.before)!.id,
      change: r.change,
      section: (r.after ?? r.before)!.section,
      description: (r.after ?? r.before)!.description,
      unit: (r.after ?? r.before)!.unit,
      before: cell(r.before),
      after: cell(r.after),
      saving: r.saving.toFixed(2),
      basis: (r.after ?? r.before)!.basis,
    })),
    savings: {
      works: c.works.toFixed(2),
      supervision: c.supervision.toFixed(2),
      discount: c.discount.toFixed(2),
      tax: c.tax.toFixed(2),
      total: c.total.toFixed(2),
    },
  };
}
export type ComparisonDto = Awaited<ReturnType<typeof getComparison>>;
