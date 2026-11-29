import { describe, expect, it } from "vitest";
import {
  computeItemCost,
  pickLaborRate,
  pickMaterialPrice,
  type ItemForCost,
  type LaborRow,
  type PriceRow,
} from "../pricing";

const t0 = new Date("2026-01-01T00:00:00Z");
const later = new Date("2026-06-01T00:00:00Z");

const price = (p: Partial<PriceRow> & { id: string; unitPrice: string }): PriceRow => ({
  materialId: "cement",
  regionId: null,
  supplierId: null,
  effectiveFrom: "2026-01-01",
  effectiveTo: null,
  createdAt: t0,
  ...p,
});

const labor = (p: Partial<LaborRow> & { id: string; unitRate: string }): LaborRow => ({
  itemId: "brick-wall",
  regionId: null,
  contractorId: null,
  effectiveFrom: "2026-01-01",
  effectiveTo: null,
  createdAt: t0,
  ...p,
});

const at = "2026-11-29";

describe("pickMaterialPrice — region, supplier and date", () => {
  it("a region row beats the global row", () => {
    const rows = [price({ id: "g", unitPrice: "100" }), price({ id: "r", regionId: "shorouk", unitPrice: "110" })];
    expect(pickMaterialPrice(rows, { regionId: "shorouk", supplierId: null, at })?.row.id).toBe("r");
  });

  it("falls back to the global row for another region", () => {
    const rows = [price({ id: "g", unitPrice: "100" }), price({ id: "r", regionId: "shorouk", unitPrice: "110" })];
    expect(pickMaterialPrice(rows, { regionId: "zagazig", supplierId: null, at })?.row.id).toBe("g");
  });

  it("ignores future-dated and expired rows", () => {
    const rows = [
      price({ id: "old", unitPrice: "90", effectiveFrom: "2025-01-01" }),
      price({ id: "future", unitPrice: "120", effectiveFrom: "2026-12-15" }),
      price({ id: "expired", unitPrice: "95", effectiveFrom: "2026-02-01", effectiveTo: "2026-03-01" }),
    ];
    expect(pickMaterialPrice(rows, { regionId: null, supplierId: null, at })?.row.id).toBe("old");
    expect(pickMaterialPrice(rows, { regionId: null, supplierId: null, at: "2026-02-15" })?.row.id).toBe("expired");
  });

  it("newest effectiveFrom wins, then the newest createdAt on the same date", () => {
    const rows = [
      price({ id: "a", unitPrice: "100", effectiveFrom: "2026-03-01" }),
      price({ id: "b", unitPrice: "105", effectiveFrom: "2026-05-01" }),
      price({ id: "c", unitPrice: "104", effectiveFrom: "2026-05-01", createdAt: later }),
    ];
    expect(pickMaterialPrice(rows, { regionId: null, supplierId: null, at })?.row.id).toBe("c");
  });

  it("inside a region tier: the item's supplier → no supplier → any supplier", () => {
    const rows = [
      price({ id: "any", regionId: "r", supplierId: "other", unitPrice: "1" }),
      price({ id: "none", regionId: "r", unitPrice: "2" }),
      price({ id: "mine", regionId: "r", supplierId: "s", unitPrice: "3" }),
    ];
    expect(pickMaterialPrice(rows, { regionId: "r", supplierId: "s", at })?.row.id).toBe("mine");
    expect(pickMaterialPrice(rows.slice(0, 2), { regionId: "r", supplierId: "s", at })?.row.id).toBe("none");
    expect(pickMaterialPrice(rows.slice(0, 1), { regionId: "r", supplierId: "s", at })?.row.id).toBe("any");
  });

  it("region beats supplier: a regional no-supplier row wins over a global supplier row", () => {
    const rows = [
      price({ id: "global-mine", supplierId: "s", unitPrice: "3" }),
      price({ id: "region-none", regionId: "r", unitPrice: "2" }),
    ];
    expect(pickMaterialPrice(rows, { regionId: "r", supplierId: "s", at })).toMatchObject({
      row: { id: "region-none" },
      tier: 2,
    });
  });

  it("no eligible row → null", () => {
    expect(pickMaterialPrice([], { regionId: "r", supplierId: null, at })).toBeNull();
  });
});

describe("pickLaborRate — contractor override", () => {
  const rows = [
    labor({ id: "global", unitRate: "100" }),
    labor({ id: "region", regionId: "r", unitRate: "120" }),
    labor({ id: "c-global", contractorId: "ahmed", unitRate: "90" }),
    labor({ id: "c-region", contractorId: "ahmed", regionId: "r", unitRate: "95" }),
  ];

  it("contractor + region → contractor global → region → global", () => {
    expect(pickLaborRate(rows, { regionId: "r", contractorId: "ahmed", at })?.row.id).toBe("c-region");
    expect(pickLaborRate(rows, { regionId: "x", contractorId: "ahmed", at })?.row.id).toBe("c-global");
    expect(pickLaborRate(rows, { regionId: "r", contractorId: null, at })?.row.id).toBe("region");
    expect(pickLaborRate(rows, { regionId: "x", contractorId: null, at })?.row.id).toBe("global");
  });

  it("a contractor without a rate falls back to the region default", () => {
    expect(pickLaborRate(rows, { regionId: "r", contractorId: "mostafa", at })?.row.id).toBe("region");
  });

  it("another contractor's rate is never used", () => {
    const only = [labor({ id: "c-region", contractorId: "ahmed", regionId: "r", unitRate: "95" })];
    expect(pickLaborRate(only, { regionId: "r", contractorId: null, at })).toBeNull();
  });
});

const brickWall: ItemForCost = {
  id: "brick-wall",
  revision: 3,
  pricingMode: "BOM_PLUS_LABOR",
  fixedUnitPrice: null,
  supplierId: null,
  components: [
    {
      materialId: "brick",
      qtyPerUnit: "55",
      wastePct: null,
      isOptional: false,
      material: { defaultWastePct: "5", nameAr: "طوب أحمر", unitCode: "pcs" },
    },
    {
      materialId: "cement",
      qtyPerUnit: "0.03",
      wastePct: "0",
      isOptional: false,
      material: { defaultWastePct: "2", nameAr: "أسمنت", unitCode: "ton" },
    },
    {
      materialId: "sand",
      qtyPerUnit: "0.06",
      wastePct: null,
      isOptional: false,
      material: { defaultWastePct: "10", nameAr: "رمل", unitCode: "m3" },
    },
    {
      materialId: "water",
      qtyPerUnit: "0.02",
      wastePct: null,
      isOptional: false,
      material: { defaultWastePct: "0", nameAr: "مياه", unitCode: "m3" },
    },
  ],
};

const brickPrices: PriceRow[] = [
  price({ id: "p-brick", materialId: "brick", unitPrice: "2.5" }),
  price({ id: "p-cement", materialId: "cement", unitPrice: "4000" }),
  price({ id: "p-sand", materialId: "sand", unitPrice: "350" }),
  price({ id: "p-water", materialId: "water", unitPrice: "20" }),
];

describe("computeItemCost", () => {
  it("golden: مباني طوب أحمر — waste default from the material, explicit 0 overrides it", () => {
    const r = computeItemCost(brickWall, brickPrices, [labor({ id: "l", unitRate: "85" })], {
      regionId: null,
      contractorId: null,
      at,
    });
    // brick 55×1.05×2.5 = 144.375; cement 0.03×1×4000 = 120; sand 0.06×1.10×350 = 23.1; water 0.02×20 = 0.4
    expect(r.materialUnitCost.toFixed(4)).toBe("287.8750");
    expect(r.laborUnitCost.toFixed(4)).toBe("85.0000");
    expect(r.unitCost.toFixed(4)).toBe("372.8750");
    expect(r.components.map((c) => c.wastePct.toString())).toEqual(["5", "0", "10", "0"]);
    expect(r.components.map((c) => c.materialPriceId)).toEqual(["p-brick", "p-cement", "p-sand", "p-water"]);
    expect(r.labor.laborRateId).toBe("l");
    expect(r.missingPrice).toBe(false);
  });

  it("rounds the material cost once at 4 dp (not per component)", () => {
    const item: ItemForCost = {
      ...brickWall,
      components: [
        {
          materialId: "a",
          qtyPerUnit: "0.333333",
          wastePct: "0",
          isOptional: false,
          material: { defaultWastePct: "0", nameAr: "أ", unitCode: "kg" },
        },
        {
          materialId: "b",
          qtyPerUnit: "0.333333",
          wastePct: "0",
          isOptional: false,
          material: { defaultWastePct: "0", nameAr: "ب", unitCode: "kg" },
        },
      ],
    };
    const rows = [
      price({ id: "pa", materialId: "a", unitPrice: "0.00015" }),
      price({ id: "pb", materialId: "b", unitPrice: "0.00015" }),
    ];
    // each component = 0.00004999995 (would round to 0.0000 alone); the sum 0.0000999999 rounds to 0.0001
    expect(
      computeItemCost(item, rows, [labor({ id: "l", unitRate: "0" })], {
        regionId: null,
        contractorId: null,
        at,
      }).materialUnitCost.toFixed(4),
    ).toBe("0.0001");
  });

  it("missing labour flags the item; a 0 rate is a valid price", () => {
    const none = computeItemCost(brickWall, brickPrices, [], { regionId: null, contractorId: null, at });
    expect(none.missing.labor).toBe(true);
    expect(none.missingPrice).toBe(true);
    expect(none.laborUnitCost.isZero()).toBe(true);
    const zero = computeItemCost(brickWall, brickPrices, [labor({ id: "l0", unitRate: "0" })], {
      regionId: null,
      contractorId: null,
      at,
    });
    expect(zero.missing.labor).toBe(false);
    expect(zero.missingPrice).toBe(false);
  });

  it("missing material price lists the material and adds 0", () => {
    const r = computeItemCost(
      brickWall,
      brickPrices.filter((p) => p.materialId !== "sand"),
      [labor({ id: "l", unitRate: "85" })],
      {
        regionId: null,
        contractorId: null,
        at,
      },
    );
    expect(r.missing.materials).toEqual(["sand"]);
    expect(r.missingPrice).toBe(true);
    expect(r.materialUnitCost.toFixed(4)).toBe("264.7750");
    expect(r.components.find((c) => c.materialId === "sand")?.unitPrice).toBeNull();
  });

  it("an optional component is left out of the cost and never flags", () => {
    const item: ItemForCost = {
      ...brickWall,
      components: [
        ...brickWall.components,
        {
          materialId: "additive",
          qtyPerUnit: "1",
          wastePct: null,
          isOptional: true,
          material: { defaultWastePct: "0", nameAr: "إضافات", unitCode: "kg" },
        },
      ],
    };
    const r = computeItemCost(item, brickPrices, [labor({ id: "l", unitRate: "85" })], {
      regionId: null,
      contractorId: null,
      at,
    });
    expect(r.missingPrice).toBe(false);
    expect(r.materialUnitCost.toFixed(4)).toBe("287.8750");
    expect(r.components.find((c) => c.materialId === "additive")?.isOptional).toBe(true);
  });

  it("contractor override changes the labour and the fingerprint", () => {
    const rates = [
      labor({ id: "region", regionId: "r", unitRate: "85" }),
      labor({ id: "ahmed", regionId: "r", contractorId: "ahmed", unitRate: "70" }),
    ];
    const base = computeItemCost(brickWall, brickPrices, rates, { regionId: "r", contractorId: null, at });
    const withC = computeItemCost(brickWall, brickPrices, rates, { regionId: "r", contractorId: "ahmed", at });
    expect(base.laborUnitCost.toFixed(2)).toBe("85.00");
    expect(withC.laborUnitCost.toFixed(2)).toBe("70.00");
    expect(withC.labor.tier).toBe(1);
    expect(withC.fingerprint).not.toBe(base.fingerprint);
  });

  it("FIXED: one price, BOM and labour ignored", () => {
    const fixed: ItemForCost = { ...brickWall, pricingMode: "FIXED", fixedUnitPrice: "1250.5" };
    const r = computeItemCost(fixed, [], [], { regionId: null, contractorId: null, at });
    expect(r.materialUnitCost.toFixed(4)).toBe("1250.5000");
    expect(r.laborUnitCost.isZero()).toBe(true);
    expect(r.unitCost.toFixed(4)).toBe("1250.5000");
    expect(r.components).toEqual([]);
    expect(r.missingPrice).toBe(false);
  });

  it("FIXED without a price → missing.fixed", () => {
    const r = computeItemCost({ ...brickWall, pricingMode: "FIXED", fixedUnitPrice: null }, [], [], {
      regionId: null,
      contractorId: null,
      at,
    });
    expect(r.missing.fixed).toBe(true);
    expect(r.missingPrice).toBe(true);
  });

  it("the fingerprint changes when a newer price row appears, and is stable otherwise", () => {
    const a = computeItemCost(brickWall, brickPrices, [labor({ id: "l", unitRate: "85" })], {
      regionId: null,
      contractorId: null,
      at,
    });
    const again = computeItemCost(brickWall, [...brickPrices].reverse(), [labor({ id: "l", unitRate: "85" })], {
      regionId: null,
      contractorId: null,
      at,
    });
    const newer = computeItemCost(
      brickWall,
      [
        ...brickPrices,
        price({ id: "p-cement-2", materialId: "cement", unitPrice: "4200", effectiveFrom: "2026-11-01" }),
      ],
      [labor({ id: "l", unitRate: "85" })],
      { regionId: null, contractorId: null, at },
    );
    expect(again.fingerprint).toBe(a.fingerprint);
    expect(newer.fingerprint).not.toBe(a.fingerprint);
    expect(newer.materialUnitCost.toFixed(4)).toBe("293.8750");
  });
});
