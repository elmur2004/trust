import { z } from "zod";
import { normalizeNumberInput } from "@/lib/digits";
import { zBomQty, zFactor, zPct, zQtyPositive, zRate, zSignedPct } from "@/lib/money";
import { MEASURES, ROOM_KINDS } from "@/modules/estimates/takeoff";

export const zId = z.string().min(1).max(64);
const zName = z.string().trim().min(1).max(200);
const zOptText = (max = 500) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullish();
const zOptId = zId.nullish().or(z.literal("").transform(() => null));
const zCode = z
  .string()
  .trim()
  .max(40)
  .transform((v) => (v === "" ? null : v.toUpperCase()))
  .nullish();
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: "INVALID_DATE" });

export const PRICING_MODES = ["BOM_PLUS_LABOR", "FIXED"] as const;

// ── units & regions ──
export const unitInput = z.object({
  id: zId.optional(),
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_]{0,15}$/, { message: "INVALID_CODE" }),
  nameAr: zName,
  nameEn: zName,
});
export type UnitInput = z.output<typeof unitInput>;

export const regionInput = z.object({ id: zId.optional(), nameAr: zName, nameEn: zOptText(200) });
export type RegionInput = z.output<typeof regionInput>;

export const setActiveInput = z.object({ id: zId, active: z.boolean() });
export type SetActiveInput = z.output<typeof setActiveInput>;

// ── suppliers & contractors ──
const zPhoneText = z
  .string()
  .trim()
  .max(30)
  .transform((v) => (v === "" ? null : normalizeNumberInput(v).replace(/[^\d+]/g, "")))
  .nullish();

export const supplierInput = z.object({
  id: zId.optional(),
  name: zName,
  phone: zPhoneText,
  category: zOptText(100),
  notes: zOptText(1000),
});
export type SupplierInput = z.output<typeof supplierInput>;

export const contractorInput = z.object({
  id: zId.optional(),
  name: zName,
  phone: zPhoneText,
  trades: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  regionIds: z.array(zId).max(50).default([]),
  rating: z.number().int().min(1).max(5).nullish(),
  notes: zOptText(1000),
});
export type ContractorInput = z.output<typeof contractorInput>;

// ── categories ──
export const categoryInput = z.object({
  id: zId.optional(),
  nameAr: zName,
  nameEn: zOptText(200),
  parentId: zOptId,
  sortOrder: z.number().int().min(0).max(10_000).default(0),
});
export type CategoryInput = z.output<typeof categoryInput>;

// ── materials & prices ──
export const conversionInput = z.object({ fromUnitId: zId, factor: zFactor });

export const materialInput = z.object({
  id: zId.optional(),
  code: zCode,
  nameAr: zName,
  nameEn: zOptText(200),
  baseUnitId: zId,
  purchaseUnitId: zOptId,
  defaultWastePct: zPct.default("0"),
  /** 1 fromUnit = factor base units (e.g. 1 bag = 50 kg). */
  conversions: z.array(conversionInput).max(10).default([]),
});
export type MaterialInput = z.output<typeof materialInput>;

export const priceInput = z.object({
  materialId: zId,
  regionId: zOptId,
  supplierId: zOptId,
  unitPrice: zRate,
  /** Price entered per this unit (converted to the base unit); omitted = base unit. */
  priceUnitId: zOptId,
  effectiveFrom: zDate,
});
export type PriceInput = z.output<typeof priceInput>;

/** Client-generated id per bulk submit: a double click or a retry returns the first result instead of compounding. */
const zMutationId = z.string().uuid();

export const bulkPriceInput = z.object({
  clientMutationId: zMutationId,
  materialIds: z.array(zId).min(1).max(10_000),
  pct: zSignedPct,
  effectiveFrom: zDate,
  regionId: zOptId,
  supplierId: zOptId,
  /** Also raise, by the same percentage, the prices already scheduled for after `effectiveFrom`. */
  includeLater: z.boolean().optional(),
});
export const bulkPricePreviewInput = bulkPriceInput.pick({
  materialIds: true,
  effectiveFrom: true,
  regionId: true,
  supplierId: true,
});
export type BulkPricePreviewInput = z.output<typeof bulkPricePreviewInput>;
export const rowIdInput = z.object({ id: zId });
export type BulkPriceInput = z.output<typeof bulkPriceInput>;

// ── items & BOM ──
export const itemInput = z
  .object({
    id: zId.optional(),
    /** The revision the form was opened with: an update is refused once a price has moved since. */
    revision: z.number().int().min(0).optional(),
    code: zCode,
    nameAr: zName,
    nameEn: zOptText(200),
    descriptionAr: zOptText(2000),
    descriptionEn: zOptText(2000),
    clientLabelAr: zOptText(200),
    categoryId: zId,
    unitId: zId,
    supplierId: zOptId,
    pricingMode: z.enum(PRICING_MODES).default("BOM_PLUS_LABOR"),
    fixedUnitPrice: zRate.nullish().or(z.literal("").transform(() => null)),
    /** What an estimate's take-off measures this item from. Left out: what the item has stays. */
    takeoff: z
      .object({
        measure: z.enum(MEASURES).nullable(),
        rooms: z.array(z.enum(ROOM_KINDS)).max(ROOM_KINDS.length).default([]),
        factor: zRate.refine((v) => Number(v) > 0, { message: "FACTOR_POSITIVE" }).default("1"),
      })
      .optional(),
  })
  .refine((v) => v.pricingMode === "FIXED" || !v.fixedUnitPrice, {
    message: "FIXED_PRICE_ONLY_FIXED",
    path: ["fixedUnitPrice"],
  })
  .refine((v) => !v.id || v.revision !== undefined, { message: "ITEM_STALE", path: ["revision"] });
export type ItemInput = z.output<typeof itemInput>;

export const componentInput = z.object({
  materialId: zId,
  qtyPerUnit: zBomQty,
  wastePct: zPct.nullish().or(z.literal("").transform(() => null)),
  isOptional: z.boolean().default(false),
});

export const setComponentsInput = z.object({
  itemId: zId,
  components: z
    .array(componentInput)
    .max(60)
    .refine((cs) => new Set(cs.map((c) => c.materialId)).size === cs.length, { message: "DUPLICATE_MATERIAL" }),
});
export type SetComponentsInput = z.output<typeof setComponentsInput>;

/** "بند بياخد معاه": the whole list of related items of one item; qtyRatio = child qty per 1 parent unit. */
export const setBundlesInput = z.object({
  itemId: zId,
  bundles: z
    .array(z.object({ childItemId: zId, qtyRatio: zQtyPositive }))
    .max(30)
    .refine((bs) => new Set(bs.map((b) => b.childItemId)).size === bs.length, { message: "DUPLICATE_BUNDLE_ITEM" }),
});
export type SetBundlesInput = z.output<typeof setBundlesInput>;

/** Bulk +% on FIXED prices: the same filter as the items list, then apply to what the preview showed. */
export const fixedPreviewInput = z.object({
  q: z.string().trim().max(100).optional(),
  categoryId: zId.optional(),
  supplierId: zId.optional(),
  pct: zSignedPct,
});
export type FixedPreviewInput = z.output<typeof fixedPreviewInput>;

export const bulkFixedInput = z.object({
  clientMutationId: zMutationId,
  pct: zSignedPct,
  /** `from` is the price the preview showed: if it moved meanwhile, nothing is changed. */
  items: z
    .array(z.object({ id: zId, from: zRate }))
    .min(1)
    .max(10_000),
});
export type BulkFixedInput = z.output<typeof bulkFixedInput>;

export const laborRateInput = z.object({
  itemId: zId,
  regionId: zOptId,
  contractorId: zOptId,
  unitRate: zRate,
  effectiveFrom: zDate,
});
export type LaborRateInput = z.output<typeof laborRateInput>;

export const bulkLaborInput = z.object({
  clientMutationId: zMutationId,
  itemIds: z.array(zId).min(1).max(10_000),
  pct: zSignedPct,
  effectiveFrom: zDate,
  regionId: zOptId,
  includeLater: z.boolean().optional(),
});
export const bulkLaborPreviewInput = bulkLaborInput.pick({ itemIds: true, effectiveFrom: true, regionId: true });
export type BulkLaborPreviewInput = z.output<typeof bulkLaborPreviewInput>;
export type BulkLaborInput = z.output<typeof bulkLaborInput>;

// ── read filters ──
export const itemFilter = z.object({
  q: z.string().trim().max(100).optional(),
  categoryId: zId.optional(),
  supplierId: zId.optional(),
  mode: z.enum(PRICING_MODES).optional(),
  missing: z.coerce.boolean().optional(),
  regionId: zId.optional(),
  archived: z.coerce.boolean().optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type ItemFilter = z.output<typeof itemFilter>;

/** `?page=` of the grids: anything odd is page 1. */
export const pageNumber = (raw: string | undefined) => itemFilter.shape.page.catch(1).parse(raw);

export const searchInput = z.object({
  q: z.string().trim().max(100),
  limit: z.number().int().min(1).max(50).default(20),
});
