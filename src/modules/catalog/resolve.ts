/**
 * Batched cost resolution for catalog items (3 queries for any number of items). Internal API with no authz:
 * callers (catalog repo, estimates service inside its send transaction) check permissions themselves.
 */
import "server-only";
import type { db as Db, Tx } from "@/lib/db";
import { asDbDate, dateOnly } from "@/lib/time";
import { computeItemCost, type ItemForCost, type LaborRow, type PriceRow, type ResolvedItemCost } from "./pricing";

type Client = Tx | typeof Db;

export interface CostRequest {
  itemId: string;
  contractorId?: string | null;
}

export const costKey = (itemId: string, contractorId?: string | null) => `${itemId}|${contractorId ?? ""}`;

export async function resolveItemCosts(
  client: Client,
  reqs: CostRequest[],
  opts: { regionId: string | null; at: string },
): Promise<Map<string, ResolvedItemCost>> {
  const out = new Map<string, ResolvedItemCost>();
  if (reqs.length === 0) return out;
  const itemIds = [...new Set(reqs.map((r) => r.itemId))];
  const contractorIds = [...new Set(reqs.map((r) => r.contractorId).filter((c): c is string => !!c))];
  const atDate = asDbDate(opts.at);
  const regionOr = opts.regionId ? [{ regionId: opts.regionId }, { regionId: null }] : [{ regionId: null }];

  const items = await client.catalogItem.findMany({
    where: { id: { in: itemIds } },
    select: {
      id: true,
      revision: true,
      pricingMode: true,
      fixedUnitPrice: true,
      supplierId: true,
      components: {
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        select: {
          materialId: true,
          qtyPerUnit: true,
          wastePct: true,
          isOptional: true,
          material: { select: { defaultWastePct: true, nameAr: true, baseUnit: { select: { code: true } } } },
        },
      },
    },
  });
  const materialIds = [...new Set(items.flatMap((i) => i.components.map((c) => c.materialId)))];

  // sequential on purpose: inside a transaction both queries share one connection
  const prices = await (materialIds.length
    ? client.materialPrice.findMany({
        where: { materialId: { in: materialIds }, effectiveFrom: { lte: atDate }, OR: regionOr },
        select: {
          id: true,
          materialId: true,
          regionId: true,
          supplierId: true,
          unitPrice: true,
          effectiveFrom: true,
          effectiveTo: true,
          createdAt: true,
        },
      })
    : Promise.resolve([]));
  const rates = await client.laborRate.findMany({
    where: {
      itemId: { in: itemIds },
      effectiveFrom: { lte: atDate },
      AND: [
        { OR: regionOr },
        { OR: [{ contractorId: null }, ...(contractorIds.length ? [{ contractorId: { in: contractorIds } }] : [])] },
      ],
    },
    select: {
      id: true,
      itemId: true,
      regionId: true,
      contractorId: true,
      unitRate: true,
      effectiveFrom: true,
      effectiveTo: true,
      createdAt: true,
    },
  });

  const priceRows: PriceRow[] = prices.map((p) => ({
    ...p,
    effectiveFrom: dateOnly(p.effectiveFrom),
    effectiveTo: p.effectiveTo ? dateOnly(p.effectiveTo) : null,
  }));
  const laborByItem = new Map<string, LaborRow[]>();
  for (const r of rates) {
    const row: LaborRow = {
      ...r,
      effectiveFrom: dateOnly(r.effectiveFrom),
      effectiveTo: r.effectiveTo ? dateOnly(r.effectiveTo) : null,
    };
    laborByItem.set(r.itemId, [...(laborByItem.get(r.itemId) ?? []), row]);
  }
  const byId = new Map(items.map((i) => [i.id, i]));

  for (const req of reqs) {
    const it = byId.get(req.itemId);
    if (!it) continue;
    const forCost: ItemForCost = {
      id: it.id,
      revision: it.revision,
      pricingMode: it.pricingMode,
      fixedUnitPrice: it.fixedUnitPrice,
      supplierId: it.supplierId,
      components: it.components.map((c) => ({
        materialId: c.materialId,
        qtyPerUnit: c.qtyPerUnit,
        wastePct: c.wastePct,
        isOptional: c.isOptional,
        material: {
          defaultWastePct: c.material.defaultWastePct,
          nameAr: c.material.nameAr,
          unitCode: c.material.baseUnit.code,
        },
      })),
    };
    const mats = new Set(it.components.map((c) => c.materialId));
    out.set(
      costKey(req.itemId, req.contractorId),
      computeItemCost(
        forCost,
        priceRows.filter((p) => mats.has(p.materialId)),
        laborByItem.get(it.id) ?? [],
        { regionId: opts.regionId, contractorId: req.contractorId ?? null, at: opts.at },
      ),
    );
  }
  return out;
}

export async function resolveItemCost(
  client: Client,
  itemId: string,
  opts: { regionId: string | null; contractorId?: string | null; at: string },
): Promise<ResolvedItemCost | null> {
  const m = await resolveItemCosts(client, [{ itemId, contractorId: opts.contractorId }], opts);
  return m.get(costKey(itemId, opts.contractorId)) ?? null;
}
