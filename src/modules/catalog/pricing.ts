/**
 * Pure price resolution and item cost (docs/plans/phase-1.md "Resolution algorithm").
 * No DB access: resolve.ts loads the candidate rows, this file decides. Rounding goes through money.ts only.
 */
import { createHash } from "node:crypto";
import { D, lineUnitPrice, materialUnitCost, round4, ZERO, type Decimal, type DecimalLike } from "@/lib/money";

export type PricingModeT = "BOM_PLUS_LABOR" | "FIXED";

export interface PriceRow {
  id: string;
  materialId: string;
  regionId: string | null;
  supplierId: string | null;
  unitPrice: DecimalLike;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo: string | null;
  createdAt: Date;
}

export interface LaborRow {
  id: string;
  itemId: string;
  regionId: string | null;
  contractorId: string | null;
  unitRate: DecimalLike;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdAt: Date;
}

export interface ItemForCost {
  id: string;
  revision: number;
  pricingMode: PricingModeT;
  fixedUnitPrice: DecimalLike | null;
  supplierId: string | null;
  components: {
    materialId: string;
    qtyPerUnit: DecimalLike;
    wastePct: DecimalLike | null;
    isOptional: boolean;
    material: { defaultWastePct: DecimalLike; nameAr: string; unitCode: string };
  }[];
}

export interface ResolvedComponent {
  materialId: string;
  nameAr: string;
  unitCode: string;
  qtyPerUnit: Decimal;
  wastePct: Decimal; // effective (component ?? material default)
  unitPrice: Decimal | null;
  materialPriceId: string | null;
  tier: number | null;
  isOptional: boolean;
}

export interface ResolvedItemCost {
  itemId: string;
  revision: number;
  pricingMode: PricingModeT;
  materialUnitCost: Decimal;
  laborUnitCost: Decimal;
  unitCost: Decimal;
  components: ResolvedComponent[];
  labor: { laborRateId: string | null; unitRate: Decimal | null; tier: number | null };
  missing: { materials: string[]; labor: boolean; fixed: boolean };
  missingPrice: boolean;
  fingerprint: string;
}

const eligible = (r: { effectiveFrom: string; effectiveTo: string | null }, at: string) =>
  r.effectiveFrom <= at && (r.effectiveTo === null || r.effectiveTo >= at);

/** Newest effectiveFrom, then newest createdAt, then highest id. */
function newest<T extends { id: string; effectiveFrom: string; createdAt: Date }>(rows: T[]): T | undefined {
  let best: T | undefined;
  for (const r of rows) {
    if (
      !best ||
      r.effectiveFrom > best.effectiveFrom ||
      (r.effectiveFrom === best.effectiveFrom &&
        (r.createdAt.getTime() > best.createdAt.getTime() ||
          (r.createdAt.getTime() === best.createdAt.getTime() && r.id > best.id)))
    )
      best = r;
  }
  return best;
}

function firstTier<T extends { id: string; effectiveFrom: string; createdAt: Date }>(
  rows: T[],
  tiers: ((r: T) => boolean)[],
): { row: T; tier: number } | null {
  for (let i = 0; i < tiers.length; i++) {
    const hit = newest(rows.filter(tiers[i]!));
    if (hit) return { row: hit, tier: i + 1 };
  }
  return null;
}

/**
 * Tiers: R+S → R+none → R+any → global+S → global+none → global+any (no region starts at tier 4).
 * Prices are per material base unit.
 */
export function pickMaterialPrice(
  rows: PriceRow[],
  opts: { regionId: string | null; supplierId: string | null; at: string },
): { row: PriceRow; tier: number } | null {
  const ok = rows.filter((r) => eligible(r, opts.at));
  const { regionId: R, supplierId: S } = opts;
  const never = () => false;
  return firstTier(ok, [
    R && S ? (r) => r.regionId === R && r.supplierId === S : never,
    R ? (r) => r.regionId === R && r.supplierId === null : never,
    R ? (r) => r.regionId === R : never,
    S ? (r) => r.regionId === null && r.supplierId === S : never,
    (r) => r.regionId === null && r.supplierId === null,
    (r) => r.regionId === null,
  ]);
}

/** Tiers: C+R → C+global → R → global (no contractor starts at tier 3). Another contractor's rate is never used. */
export function pickLaborRate(
  rows: LaborRow[],
  opts: { regionId: string | null; contractorId: string | null; at: string },
): { row: LaborRow; tier: number } | null {
  const ok = rows.filter((r) => eligible(r, opts.at));
  const { regionId: R, contractorId: C } = opts;
  const never = () => false;
  return firstTier(ok, [
    C && R ? (r) => r.contractorId === C && r.regionId === R : never,
    C ? (r) => r.contractorId === C && r.regionId === null : never,
    R ? (r) => r.contractorId === null && r.regionId === R : never,
    (r) => r.contractorId === null && r.regionId === null,
  ]);
}

export function computeItemCost(
  item: ItemForCost,
  priceRows: PriceRow[],
  laborRows: LaborRow[],
  opts: { regionId: string | null; contractorId: string | null; at: string },
): ResolvedItemCost {
  const missing = { materials: [] as string[], labor: false, fixed: false };
  let components: ResolvedComponent[] = [];
  let materialCost: Decimal;
  let laborCost: Decimal = ZERO;
  let labor: ResolvedItemCost["labor"] = { laborRateId: null, unitRate: null, tier: null };

  if (item.pricingMode === "FIXED") {
    missing.fixed = item.fixedUnitPrice === null;
    materialCost = round4(item.fixedUnitPrice ?? ZERO);
  } else {
    const byMaterial = new Map<string, PriceRow[]>();
    for (const p of priceRows) byMaterial.set(p.materialId, [...(byMaterial.get(p.materialId) ?? []), p]);
    components = item.components.map((c) => {
      const hit = pickMaterialPrice(byMaterial.get(c.materialId) ?? [], {
        regionId: opts.regionId,
        supplierId: item.supplierId,
        at: opts.at,
      });
      if (!hit && !c.isOptional) missing.materials.push(c.materialId);
      return {
        materialId: c.materialId,
        nameAr: c.material.nameAr,
        unitCode: c.material.unitCode,
        qtyPerUnit: D(c.qtyPerUnit),
        wastePct: D(c.wastePct ?? c.material.defaultWastePct),
        unitPrice: hit ? D(hit.row.unitPrice) : null,
        materialPriceId: hit?.row.id ?? null,
        tier: hit?.tier ?? null,
        isOptional: c.isOptional,
      };
    });
    materialCost = materialUnitCost(
      components
        .filter((c) => !c.isOptional && c.unitPrice !== null)
        .map((c) => ({
          materialId: c.materialId,
          qtyPerUnit: c.qtyPerUnit,
          wastePct: c.wastePct,
          unitPrice: c.unitPrice!,
        })),
    );
    const hit = pickLaborRate(
      laborRows.filter((r) => r.itemId === item.id),
      opts,
    );
    if (hit) {
      labor = { laborRateId: hit.row.id, unitRate: D(hit.row.unitRate), tier: hit.tier };
      laborCost = round4(hit.row.unitRate);
    } else missing.labor = true;
  }

  const unitCost = lineUnitPrice({ qty: "1", materialUnitCost: materialCost, laborUnitCost: laborCost });
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify([
        item.revision,
        item.pricingMode,
        item.fixedUnitPrice === null ? null : D(item.fixedUnitPrice).toFixed(4),
        components.map((c) => [
          c.materialId,
          c.materialPriceId,
          c.wastePct.toFixed(3),
          c.qtyPerUnit.toFixed(6),
          c.isOptional,
        ]),
        labor.laborRateId,
      ]),
    )
    .digest("hex")
    .slice(0, 32);

  return {
    itemId: item.id,
    revision: item.revision,
    pricingMode: item.pricingMode,
    materialUnitCost: materialCost,
    laborUnitCost: laborCost,
    unitCost,
    components,
    labor,
    missing,
    missingPrice: missing.materials.length > 0 || missing.labor || missing.fixed,
    fingerprint,
  };
}
