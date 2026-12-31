import { z } from "zod";
import { zMoney, zPct, zQty, zQtyPositive, zRate, zSignedQty } from "@/lib/money";
import { LINE_MEASURES, OPENING_KINDS, ROOM_KINDS, SIZES, sizesOf } from "./takeoff";

export const zId = z.string().min(1).max(64);
const zReason = z.string().trim().min(3).max(500);
const zOptText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullish();
const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: "INVALID_DATE" });
const zRevision = z.number().int().min(0);

export const createInput = z.object({
  from: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("blank") }),
    z.object({ kind: z.literal("template"), templateId: zId }),
    z.object({ kind: z.literal("copy"), versionId: zId }),
  ]),
  title: z.string().trim().min(2).max(200),
  clientId: zId.nullish(),
  regionId: zId,
  areaM2: zQty.nullish().or(z.literal("").transform(() => null)),
  supervisionPct: zPct.optional(),
  /** Another apartment is measured next: only the lines and prices of the source come along, not its measurements. */
  unmeasured: z.boolean().optional(),
});
export type CreateInput = z.output<typeof createInput>;

/** The form around an uploaded Excel estimate (multipart: every value arrives as text). */
const zFlag = z
  .enum(["0", "1"])
  .default("0")
  .transform((v) => v === "1");
export const importInput = z.object({
  target: z.enum(["ESTIMATE", "TEMPLATE"]),
  title: z.string().trim().min(2).max(200),
  clientId: zId.nullish().or(z.literal("").transform(() => null)),
  regionId: zId,
  areaM2: zQty.nullish().or(z.literal("").transform(() => null)),
  addToCatalog: zFlag,
  notesToClient: zFlag,
});
export type ImportInput = z.output<typeof importInput>;

export const headerInput = z.object({
  versionId: zId,
  expectedRevision: zRevision,
  title: z.string().trim().min(2).max(200).optional(),
  clientId: zId.nullish(),
  /** The pictures, rooms and materials in it were the first client's: they are this one's after all. */
  keepWork: z.boolean().optional(),
  areaM2: zQty.nullish().or(z.literal("").transform(() => null)),
  regionId: zId.optional(),
  supervisionPct: zPct.optional(),
  /** Take the supervision % on what the client buys himself too. */
  superviseClientMaterials: z.boolean().optional(),
  discountAmount: zMoney.optional(),
  discountReason: zOptText(500),
  /** Tick "show the discount reason to the client" (internal by default). */
  discountReasonOnPdf: z.boolean().optional(),
  notes: zOptText(4000),
  terms: zOptText(8000),
  validUntil: zDate.nullish().or(z.literal("").transform(() => null)),
});
export type HeaderInput = z.output<typeof headerInput>;

export const sectionInput = z.object({
  versionId: zId,
  titleAr: z.string().trim().min(1).max(120),
  categoryId: zId.nullish(),
});
export const sectionsFromCategoriesInput = z.object({ versionId: zId, categoryIds: z.array(zId).min(1).max(40) });
export const renameSectionInput = z.object({ sectionId: zId, titleAr: z.string().trim().min(1).max(120) });
export const reorderSectionsInput = z.object({ versionId: zId, sectionIds: z.array(zId).min(1).max(100) });
export const sectionIdInput = z.object({ sectionId: zId });

export const addLineInput = z.object({
  versionId: zId,
  sectionId: zId,
  catalogItemId: zId,
  /** Left out: measured from the rooms by the item's usual take-off. */
  qty: zQtyPositive.optional(),
  contractorId: zId.nullish(),
  clientSuppliedMaterials: z.boolean().default(false),
});
export type AddLineInput = z.output<typeof addLineInput>;

export const customLineInput = z.object({
  versionId: zId,
  sectionId: zId,
  descriptionAr: z.string().trim().min(2).max(300),
  unitCode: z.string().trim().min(1).max(20),
  qty: zQtyPositive,
  unitPrice: zRate,
  reason: zReason,
});
export type CustomLineInput = z.output<typeof customLineInput>;

export const updateLineInput = z.object({
  lineId: zId,
  qty: zQtyPositive.optional(),
  contractorId: zId.nullish(),
  clientSuppliedMaterials: z.boolean().optional(),
  sectionId: zId.optional(),
});
export type UpdateLineInput = z.output<typeof updateLineInput>;

export const setQuantitiesInput = z.object({
  versionId: zId,
  rows: z
    .array(z.object({ lineId: zId, qty: zQtyPositive }))
    .min(1)
    .max(500),
});
const zDim = zQty.nullish().or(z.literal("").transform(() => null));
const zCount = z.coerce.number().int().min(0).max(999);

export const MAX_ROOMS = 200;
export const MAX_SHEETS = 60;
export const MAX_SHEET_ROWS = 500;
export const MAX_ROWS_IN_ALL = 3000;
export const MAX_FLOORS = 99;

const zUpstand = (v: string | null | undefined) => !v || Number(v) <= 5;
const roomInput = z.object({
  nameAr: z.string().trim().min(1).max(80),
  kind: z.enum(ROOM_KINDS),
  /** الدور: only where there is more than one. */
  level: zOptText(60),
  /** How many floors are like its own. */
  floors: z.coerce.number().int().min(1).max(MAX_FLOORS).default(1),
  count: z.coerce.number().int().min(1).max(500).default(1),
  length: zDim,
  width: zDim,
  height: zDim,
  tileHeight: zDim,
  floorArea: zDim,
  perimeter: zDim,
  ceilingDrop: zQty.default("0"),
  doorCount: zCount.default(0),
  doorWidth: zQty.default("0.9"),
  doorHeight: zQty.default("2.2"),
  windowCount: zCount.default(0),
  windowWidth: zQty.default("0"),
  windowHeight: zQty.default("0"),
  lightPoints: zCount.default(0),
  socketPoints: zCount.default(0),
  waterPoints: zCount.default(0),
  acUnits: zCount.default(0),
  waterproofHeight: zDim.refine(zUpstand, { message: "UPSTAND_TOO_HIGH" }),
  wallExtra: zSignedQty.default("0"),
  openings: z
    .array(
      z.object({
        kind: z.enum(OPENING_KINDS),
        count: z.coerce.number().int().min(1).max(999).default(1),
        width: zQtyPositive,
        height: zQtyPositive,
      }),
    )
    .max(60)
    .default([]),
});
export type RoomInput = z.output<typeof roomInput>;

export const sheetInput = z
  .object({
    /** What the page calls it: rules point at it before it has an id. */
    key: zId,
    id: zId.nullish(),
    nameAr: z.string().trim().min(1).max(120),
    unitCode: z.string().trim().min(1).max(20),
    rows: z
      .array(
        z
          .object({
            place: zOptText(120),
            label: zOptText(300),
            deduct: z.boolean().default(false),
            count: zDim,
            length: zDim,
            width: zDim,
            height: zDim,
          })
          .refine((r) => [r.count, r.length, r.width, r.height].some((x) => x), { message: "ROW_EMPTY" }),
      )
      .max(MAX_SHEET_ROWS),
  })
  // a size its unit has no place for would be kept and never counted
  .refine((s) => s.rows.every((r) => SIZES.every((f) => !r[f] || sizesOf(s.unitCode).includes(f))), {
    message: "SIZE_NOT_OF_UNIT",
  });
export type SheetInput = z.output<typeof sheetInput>;

export const ruleInput = z.object({
  lineId: zId,
  measure: z.enum(LINE_MEASURES).nullable(),
  /** The key of a sheet of the page, or the id of one the estimate has. */
  sheet: zId.nullish(),
  rooms: z.array(z.enum(ROOM_KINDS)).max(ROOM_KINDS.length).default([]),
  /** Rooms by their names, besides the kinds. */
  names: z.array(z.string().trim().min(1).max(80)).max(40).default([]),
  factor: zRate.refine((v) => Number(v) > 0, { message: "FACTOR_POSITIVE" }).default("1"),
  /** Added after the factor; may take away ("-4"). */
  extra: zSignedQty.default("0"),
  manual: z.boolean().default(false),
});

export const takeoffInput = z.object({
  versionId: zId,
  expectedRevision: zRevision,
  waterproofUpstand: zQty.refine(zUpstand, { message: "UPSTAND_TOO_HIGH" }).default("0.3"),
  rooms: z.array(roomInput).max(MAX_ROOMS),
  /** Left out: the estimate keeps the sheets it has. */
  sheets: z
    .array(sheetInput)
    .max(MAX_SHEETS)
    .refine((xs) => xs.reduce((n, x) => n + x.rows.length, 0) <= MAX_ROWS_IN_ALL, { message: "MEASURE_ROWS_TOO_MANY" })
    .refine((xs) => new Set(xs.map((x) => x.key)).size === xs.length, { message: "VALIDATION" })
    .optional(),
  rules: z
    .array(ruleInput.refine((r) => (r.measure === "SHEET") === !!r.sheet, { message: "VALIDATION" }))
    .max(500)
    .default([]),
});
export type TakeoffInput = z.output<typeof takeoffInput>;

export const basisInput = z.object({ lineId: zId, basis: zOptText(300) });

export const lineIdInput = z.object({ lineId: zId });
export const overrideInput = z.object({ lineId: zId, unitPrice: zRate, reason: zReason });
export const bundleInput = z.object({ lineId: zId, childItemIds: z.array(zId).min(1).max(20) });
export const refreshInput = z.object({ versionId: zId, lineIds: z.array(zId).max(500).optional() });

export const paymentTermsInput = z.object({
  versionId: zId,
  terms: z.array(z.object({ label: z.string().trim().min(1).max(120), percent: zPct })).max(12),
});

/** Pictures printed under one section: more than a row of them pushes the lines off the page. */
export const MAX_SECTION_PHOTOS = 3;
export const MAX_CAPTION = 120;
export const photoIdInput = z.object({ photoId: zId });
export const photoCaptionsInput = z.object({
  versionId: zId,
  captions: z
    .array(z.object({ photoId: zId, caption: z.string().trim().max(MAX_CAPTION).nullable() }))
    .min(1)
    .max(MAX_SECTION_PHOTOS),
});

export const setClientInput = z.object({ estimateId: zId, clientId: zId });
export const versionIdInput = z.object({ versionId: zId });
export const estimateIdInput = z.object({ estimateId: zId });
export const returnInput = z.object({ versionId: zId, reason: zReason });
export const templateInput = z.object({
  versionId: zId,
  title: z.string().trim().min(2).max(200),
  /** Its rooms and sheets are those of a typical apartment: every estimate made from it starts with their sizes. */
  keepRooms: z.boolean().default(false),
});
export type TemplateInput = z.input<typeof templateInput>;

export const decisionInput = z
  .object({
    versionId: zId,
    decision: z.enum(["ACCEPTED", "REJECTED"]),
    reason: zOptText(500),
    evidenceAssetId: zId.nullish(),
  })
  .refine((v) => v.decision === "ACCEPTED" || (v.reason && v.reason.length >= 3), {
    message: "REASON_REQUIRED",
    path: ["reason"],
  });
export type DecisionInput = z.output<typeof decisionInput>;

export const listFilter = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(["DRAFT", "IN_REVIEW", "APPROVED_INTERNAL", "SENT", "ACCEPTED", "REJECTED", "EXPIRED"]).optional(),
  clientId: zId.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type ListFilter = z.output<typeof listFilter>;

export const PDF_VARIANTS = ["client-summary", "client-detailed", "internal-costing", "materials-list"] as const;
export type PdfVariant = (typeof PDF_VARIANTS)[number];
