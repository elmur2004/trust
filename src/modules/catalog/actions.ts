"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import { contractorsFor, getItem, materialPriceHistory, searchItems, searchMaterials } from "./repo";
import {
  bulkLaborInput,
  bulkPriceInput,
  categoryInput,
  contractorInput,
  itemInput,
  laborRateInput,
  materialInput,
  priceInput,
  regionInput,
  searchInput,
  setActiveInput,
  setComponentsInput,
  supplierInput,
  unitInput,
  zId,
} from "./schema";
import * as svc from "./service";

const refresh = () => revalidatePath("/catalog", "layout");

export const saveUnitAction = defineAction(unitInput, async (ctx, i) => {
  const r = await svc.saveUnit(ctx, i);
  refresh();
  return r;
});
export const saveRegionAction = defineAction(regionInput, async (ctx, i) => {
  const r = await svc.saveRegion(ctx, i);
  refresh();
  return r;
});
export const saveSupplierAction = defineAction(supplierInput, async (ctx, i) => {
  const r = await svc.saveSupplier(ctx, i);
  refresh();
  return r;
});
export const saveContractorAction = defineAction(contractorInput, async (ctx, i) => {
  const r = await svc.saveContractor(ctx, i);
  refresh();
  return r;
});
export const saveCategoryAction = defineAction(categoryInput, async (ctx, i) => {
  const r = await svc.saveCategory(ctx, i);
  refresh();
  return r;
});
export const saveMaterialAction = defineAction(materialInput, async (ctx, i) => {
  const r = await svc.saveMaterial(ctx, i);
  refresh();
  return r;
});
export const addMaterialPriceAction = defineAction(priceInput, async (ctx, i) => {
  const r = await svc.addMaterialPrice(ctx, i);
  refresh();
  return r;
});
export const bulkAdjustPricesAction = defineAction(bulkPriceInput, async (ctx, i) => {
  const r = await svc.bulkAdjustPrices(ctx, i);
  refresh();
  return r;
});
export const saveItemAction = defineAction(itemInput, async (ctx, i) => {
  const r = await svc.saveItem(ctx, i);
  refresh();
  return r;
});
export const setItemComponentsAction = defineAction(setComponentsInput, async (ctx, i) => {
  const r = await svc.setItemComponents(ctx, i);
  refresh();
  return r;
});
export const addLaborRateAction = defineAction(laborRateInput, async (ctx, i) => {
  const r = await svc.addLaborRate(ctx, i);
  refresh();
  return r;
});
export const bulkAdjustLaborAction = defineAction(bulkLaborInput, async (ctx, i) => {
  const r = await svc.bulkAdjustLaborRates(ctx, i);
  refresh();
  return r;
});

const archiveInput = setActiveInput.extend({
  kind: z.enum(["unit", "region", "supplier", "contractor", "category", "material", "item"]),
});
export const setActiveAction = defineAction(archiveInput, async (ctx, { kind, ...i }) => {
  const r = await svc.setActive(ctx, kind, i);
  refresh();
  return r;
});

// ── reads used by client components (comboboxes, drawers) ──

export const searchMaterialsAction = defineAction(searchInput, async (ctx, i) =>
  (await searchMaterials(ctx, i.q, i.limit)).map((m) => ({
    id: m.id,
    label: m.nameAr,
    hint: [m.code, m.baseUnit.nameAr].filter(Boolean).join(" · "),
    defaultWastePct: m.defaultWastePct.toString(),
    unitName: m.baseUnit.nameAr,
  })),
);

export const searchItemsAction = defineAction(
  searchInput.extend({ categoryId: zId.optional(), supplierId: zId.optional() }),
  async (ctx, i) =>
    (await searchItems(ctx, i)).map((it) => ({
      id: it.id,
      label: it.nameAr,
      hint: [it.code, it.unit.nameAr, it.supplier?.name].filter(Boolean).join(" · "),
      unitCode: it.unit.code,
      categoryId: it.categoryId,
    })),
);

export const getItemAction = defineAction(
  z.object({ id: zId, regionId: zId.nullish(), contractorId: zId.nullish() }),
  async (ctx, i) => getItem(ctx, i.id, { regionId: i.regionId, contractorId: i.contractorId }),
);

export const priceHistoryAction = defineAction(z.object({ materialId: zId }), async (ctx, i) =>
  materialPriceHistory(ctx, i.materialId),
);

export const contractorsForAction = defineAction(z.object({ itemId: zId, regionId: zId.nullable() }), async (ctx, i) =>
  contractorsFor(ctx, i),
);
