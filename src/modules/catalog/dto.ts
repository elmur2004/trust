/** Staff DTOs for the catalog (Decimal → string). Never used by the portal. */
import type { ResolvedItemCost } from "./pricing";

export interface CostDto {
  materialUnitCost: string;
  laborUnitCost: string;
  unitCost: string;
  missingPrice: boolean;
  missing: { materials: string[]; labor: boolean; fixed: boolean };
  laborRateId: string | null;
  laborTier: number | null;
  components: {
    materialId: string;
    nameAr: string;
    unitPrice: string | null;
    wastePct: string;
    qtyPerUnit: string;
    tier: number | null;
    isOptional: boolean;
  }[];
  fingerprint: string;
}

export function costDto(c: ResolvedItemCost | undefined | null): CostDto | null {
  if (!c) return null;
  return {
    materialUnitCost: c.materialUnitCost.toFixed(4),
    laborUnitCost: c.laborUnitCost.toFixed(4),
    unitCost: c.unitCost.toFixed(4),
    missingPrice: c.missingPrice,
    missing: c.missing,
    laborRateId: c.labor.laborRateId,
    laborTier: c.labor.tier,
    components: c.components.map((x) => ({
      materialId: x.materialId,
      nameAr: x.nameAr,
      unitPrice: x.unitPrice?.toFixed(4) ?? null,
      wastePct: x.wastePct.toString(),
      qtyPerUnit: x.qtyPerUnit.toString(),
      tier: x.tier,
      isOptional: x.isOptional,
    })),
    fingerprint: c.fingerprint,
  };
}
