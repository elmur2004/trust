import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  bomRollup,
  componentLine,
  D,
  estimateMargin,
  estimateTotals,
  lineTotal,
  lineUnitPrice,
  round2,
  sectionSubtotals,
  splitByPercents,
  sum,
  type EstimateLineInput,
} from "@/lib/money";
import { contentHashOf, type SnapshotInput } from "../hash";
import { oldShape } from "./hash-fixture";

// decimal-string arbitraries (never JS floats for money)
const dec = (maxInt: number, dp: number, min = 0) =>
  fc
    .tuple(fc.integer({ min, max: maxInt }), fc.integer({ min: 0, max: 10 ** dp - 1 }))
    .map(([i, f]) => `${i}.${String(f).padStart(dp, "0")}`);
const lineArb = fc.record({
  qty: dec(5000, 3, 0).filter((q) => D(q).gt(0)),
  materialUnitCost: dec(20000, 4),
  laborUnitCost: dec(5000, 4),
  overrideUnitPrice: fc.option(dec(30000, 4), { nil: null }),
  clientSuppliedMaterials: fc.boolean(),
});

describe("estimate totals — golden fixtures", () => {
  it("plain lines: Σ rounded lines + 15% supervision", () => {
    const lines: EstimateLineInput[] = [
      { qty: "120", materialUnitCost: "287.875", laborUnitCost: "85" }, // 372.875 × 120 = 44745.00
      { qty: "36.5", materialUnitCost: "12.3333", laborUnitCost: "75" }, // 87.3333 × 36.5 = 3187.665… → 3187.67
      { qty: "14", materialUnitCost: "34", laborUnitCost: "150" }, // 184 × 14 = 2576.00
    ];
    const t = estimateTotals(lines, { supervisionPct: "15" });
    expect(t.lineTotals.map((x) => x.toFixed(2))).toEqual(["44745.00", "3187.67", "2576.00"]);
    expect(t.directCost.toFixed(2)).toBe("50508.67");
    expect(t.supervisionAmount.toFixed(2)).toBe("7576.30"); // 7576.3005 → .30
    expect(t.grandTotal.toFixed(2)).toBe("58084.97");
  });

  it("override + client-supplied materials", () => {
    const t = estimateTotals(
      [
        { qty: "50", materialUnitCost: "450", laborUnitCost: "120", overrideUnitPrice: "520" }, // 26000
        { qty: "80", materialUnitCost: "100", laborUnitCost: "55", clientSuppliedMaterials: true }, // 55 × 80 = 4400
      ],
      { supervisionPct: "10" },
    );
    expect(t.directCost.toFixed(2)).toBe("30400.00");
    expect(t.supervisionAmount.toFixed(2)).toBe("3040.00");
    expect(t.grandTotal.toFixed(2)).toBe("33440.00");
    // the override is split by the computed ratio 450 : 120
    expect(t.subtotalMaterials.toFixed(2)).toBe("20526.32");
    expect(t.subtotalLabor.toFixed(2)).toBe("9873.68");
  });

  it("12% supervision and a 2,000 discount", () => {
    const t = estimateTotals([{ qty: "100", materialUnitCost: "200", laborUnitCost: "50" }], {
      supervisionPct: "12",
      discount: "2000",
    });
    expect(t.directCost.toFixed(2)).toBe("25000.00");
    expect(t.supervisionAmount.toFixed(2)).toBe("3000.00");
    expect(t.grandTotal.toFixed(2)).toBe("26000.00");
  });
});

describe("estimate totals — properties (fast-check)", () => {
  it("grand total = round2(Σ round2(q × p) + round2(direct × pct / 100) − discount)", () => {
    fc.assert(
      fc.property(fc.array(lineArb, { minLength: 1, maxLength: 40 }), dec(30, 3), dec(1000, 2), (lines, pct, disc) => {
        const t = estimateTotals(lines, { supervisionPct: pct, discount: disc });
        const direct = sum(lines.map((l) => lineTotal(l.qty, lineUnitPrice(l))));
        const sup = round2(direct.times(D(pct)).div(100));
        expect(t.directCost.eq(direct)).toBe(true);
        expect(t.grandTotal.eq(round2(direct.plus(sup).minus(round2(disc))))).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it("materials + labour subtotals always add up to the direct cost", () => {
    fc.assert(
      fc.property(fc.array(lineArb, { minLength: 1, maxLength: 40 }), (lines) => {
        const t = estimateTotals(lines, { supervisionPct: "15" });
        expect(t.subtotalMaterials.plus(t.subtotalLabor).eq(t.directCost)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it("line order never changes the totals; Σ section subtotals = direct cost", () => {
    fc.assert(
      fc.property(fc.array(lineArb, { minLength: 1, maxLength: 30 }), (lines) => {
        const a = estimateTotals(lines, { supervisionPct: "15" });
        const b = estimateTotals([...lines].reverse(), { supervisionPct: "15" });
        expect(a.grandTotal.eq(b.grandTotal)).toBe(true);
        const subs = sectionSubtotals(a.lineTotals.map((lt, i) => ({ sectionId: `s${i % 3}`, lineTotal: lt })));
        expect(sum([...subs.values()]).eq(a.directCost)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("0% supervision and no discount → grand total = direct cost", () => {
    fc.assert(
      fc.property(fc.array(lineArb, { minLength: 1, maxLength: 20 }), (lines) => {
        const t = estimateTotals(lines, { supervisionPct: "0" });
        expect(t.grandTotal.eq(t.directCost)).toBe(true);
      }),
    );
  });

  it("splitByPercents sums exactly to the total", () => {
    fc.assert(
      fc.property(
        dec(9_999_999, 2),
        fc.array(fc.integer({ min: 1, max: 40 }), { minLength: 1, maxLength: 6 }),
        (total, parts) => {
          const s = sum(parts.map(String));
          const pcts = parts.map((p) => D(String(p)).times(100).div(s).toFixed(3));
          expect(sum(splitByPercents(total, pcts)).eq(D(total))).toBe(true);
        },
      ),
    );
  });
});

describe("BOM roll-up and components", () => {
  it("roll-up = Σ line qty × qty/unit × (1 + waste), rounded once at the end", () => {
    const lines = [
      {
        qty: "120",
        components: [
          { materialId: "brick", qtyPerUnit: "55", wastePct: "5" },
          { materialId: "cement", qtyPerUnit: "0.03", wastePct: "0" },
        ],
      },
      { qty: "33.3", components: [{ materialId: "cement", qtyPerUnit: "0.012", wastePct: "0" }] },
    ];
    const r = bomRollup(lines);
    expect(r.get("brick")!.toFixed(3)).toBe("6930.000");
    expect(r.get("cement")!.toFixed(3)).toBe("4.000"); // 3.6 + 0.3996 = 3.9996 → 4.000
    // per-row display totals are rounded separately and can differ by ≤ 0.0005 per row
    const perRow = componentLine("33.3", { qtyPerUnit: "0.012", wastePct: "0", unitPrice: "4500" });
    expect(perRow.totalQty.toFixed(3)).toBe("0.400");
    expect(perRow.totalCost.toFixed(2)).toBe("1798.20");
  });

  it("internal margin = grand − tax − Σ computed cost", () => {
    const m = estimateMargin([{ qty: "10", materialUnitCost: "100", laborUnitCost: "50" }], {
      grandTotal: "1725",
      taxAmount: "0",
    });
    expect(m.cost.toFixed(2)).toBe("1500.00");
    expect(m.margin.toFixed(2)).toBe("225.00");
    expect(m.marginPct.toFixed(2)).toBe("13.04");
  });
});

describe("contentHash", () => {
  const snap = (): SnapshotInput => ({
    header: {
      regionId: "r",
      priceListAsOf: "2026-11-29",
      supervisionPct: "15",
      discountAmount: "0",
      discountReason: null,
      taxPct: "0",
      subtotalMaterials: "100",
      subtotalLabor: "50",
      directCost: "150",
      supervisionAmount: "22.5",
      taxAmount: "0",
      grandTotal: "172.5",
      notes: null,
      terms: null,
    },
    sections: [{ id: "s1", titleAr: "مباني", sortOrder: 0, subtotal: "150" }],
    lines: [
      {
        id: "l1",
        sectionId: "s1",
        sortOrder: 0,
        catalogItemId: "i",
        catalogItemRevision: 1,
        descriptionSnapshotAr: "مباني",
        unitSnapshot: "m2",
        pricingModeSnapshot: "BOM_PLUS_LABOR",
        qty: "1",
        contractorId: null,
        laborRateId: "lr",
        laborUnitCostSnapshot: "50",
        materialUnitCostSnapshot: "100",
        computedUnitPrice: "150",
        overrideUnitPrice: null,
        overrideReason: null,
        lineTotal: "150",
        clientSuppliedMaterials: false,
        components: [
          {
            id: "c1",
            materialId: "m1",
            qtyPerUnit: "1",
            wastePct: "0",
            unitPriceSnapshot: "60",
            materialPriceId: "p1",
          },
          {
            id: "c2",
            materialId: "m2",
            qtyPerUnit: "1",
            wastePct: "0",
            unitPriceSnapshot: "40",
            materialPriceId: "p2",
          },
        ],
      },
    ],
    terms: [],
  });

  it("is stable under Decimal formatting and row order, and changes with content", () => {
    const a = snap();
    const b = snap();
    b.header.supervisionPct = "15.000";
    b.lines[0]!.components.reverse();
    expect(contentHashOf(a)).toBe(contentHashOf(b));
    const c = snap();
    c.lines[0]!.qty = "1.001";
    expect(contentHashOf(c)).not.toBe(contentHashOf(a));
  });

  it("a version sent before rooms, basis and client materials existed keeps the hash it was sent with", () => {
    const sent = "3452b85934aa87900e668de708f4fbf7dc10dc4688d46188f6dd445836f7b6ed"; // written by the code of that time
    expect(contentHashOf(oldShape)).toBe(sent);
    // the columns those versions got since then, at their defaults
    const now: SnapshotInput = {
      ...oldShape,
      header: {
        ...oldShape.header,
        clientMaterialsTotal: "0",
        superviseClientMaterials: false,
        waterproofUpstand: "0.3",
      },
      lines: oldShape.lines.map((l) => ({
        ...l,
        basis: null,
        takeoffMeasure: null,
        measureSheetId: null,
        takeoffRooms: [],
        takeoffRoomNames: [],
        takeoffFactor: "1",
        takeoffExtra: "0",
        qtyManual: false,
        clientMaterialsCost: "0",
      })),
      rooms: [],
      sheets: [],
      photos: [],
    };
    expect(contentHashOf(now)).toBe(sent);
    // and each of them counts once it is set
    const line = now.lines[0]!;
    for (const changed of [
      { ...now, header: { ...now.header, clientMaterialsTotal: "10" } },
      { ...now, header: { ...now.header, superviseClientMaterials: true } },
      { ...now, lines: [{ ...line, basis: "من اللوحة" }] },
      { ...now, lines: [{ ...line, takeoffMeasure: "WALL_AREA" }] },
      { ...now, lines: [{ ...line, clientMaterialsCost: "10" }] },
      { ...now, sheets: [{ id: "s", sortOrder: 0, nameAr: "مباني", unitCode: "m2", rows: [] }] },
      { ...now, photos: [{ id: "p", sortOrder: 0, sectionId: null, assetId: "a", captionAr: null }] },
    ])
      expect(contentHashOf(changed)).not.toBe(sent);
  });

  it("follows every figure a quantity is measured from", () => {
    const line = {
      ...oldShape.lines[0]!,
      takeoffMeasure: "SHEET",
      measureSheetId: "s1",
      takeoffRooms: [],
      takeoffFactor: "1",
      takeoffExtra: "0",
    };
    const room = {
      id: "r1",
      sortOrder: 0,
      nameAr: "حمام الماستر",
      kind: "BATHROOM",
      count: 1,
      ...{ length: "2", width: "2", height: "2.8", tileHeight: null, floorArea: null, perimeter: null },
      ...{ ceilingDrop: "0", doorCount: 0, doorWidth: "0", doorHeight: "0" },
      ...{ windowCount: 0, windowWidth: "0", windowHeight: "0" },
      ...{ lightPoints: 0, socketPoints: 0, waterPoints: 0, acUnits: 0 },
      level: null as string | null,
      waterproofHeight: null as string | null,
      wallExtra: "0",
      floors: 1,
      openings: [{ id: "o1", sortOrder: 0, kind: "DOOR", count: 1, width: "0.8", height: "2.2" }],
    };
    const row = { id: "x1", sortOrder: 0, place: "الريسبشن", label: null, deduct: false };
    const sheet = {
      id: "s1",
      sortOrder: 0,
      nameAr: "مباني",
      unitCode: "m2",
      rows: [{ ...row, count: null, length: "3", width: "2.8", height: null }],
    };
    const of = (over: Partial<SnapshotInput> = {}) =>
      contentHashOf({ ...oldShape, lines: [line], rooms: [room], sheets: [sheet], ...over });
    const base = of();
    expect(of({ rooms: [{ ...room, wallExtra: "0.000" }] })).toBe(base);
    const changed = [
      of({ rooms: [{ ...room, level: "الأول" }] }),
      of({ rooms: [{ ...room, floors: 4 }] }),
      of({ rooms: [{ ...room, waterproofHeight: "0.15" }] }),
      of({ rooms: [{ ...room, wallExtra: "1" }] }),
      of({ rooms: [{ ...room, openings: [{ ...room.openings[0]!, width: "0.9" }] }] }),
      of({ sheets: [{ ...sheet, rows: [{ ...sheet.rows[0]!, deduct: true }] }] }),
      of({ sheets: [{ ...sheet, unitCode: "lm" }] }),
      of({ lines: [{ ...line, measureSheetId: "s2" }] }),
      of({ lines: [{ ...line, takeoffRoomNames: ["حمام الماستر"] }] }),
    ];
    expect(new Set([base, ...changed]).size).toBe(changed.length + 1);
  });
});
