import { z } from "zod";
import { zMoney, zPct, zQty, zQtyPositive, zRate } from "@/lib/money";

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
});
export type CreateInput = z.output<typeof createInput>;

export const headerInput = z.object({
  versionId: zId,
  expectedRevision: zRevision,
  title: z.string().trim().min(2).max(200).optional(),
  clientId: zId.nullish(),
  areaM2: zQty.nullish().or(z.literal("").transform(() => null)),
  regionId: zId.optional(),
  supervisionPct: zPct.optional(),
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
  qty: zQtyPositive,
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
export const lineIdInput = z.object({ lineId: zId });
export const overrideInput = z.object({ lineId: zId, unitPrice: zRate, reason: zReason });
export const bundleInput = z.object({ lineId: zId, childItemIds: z.array(zId).min(1).max(20) });
export const refreshInput = z.object({ versionId: zId, lineIds: z.array(zId).max(500).optional() });

export const paymentTermsInput = z.object({
  versionId: zId,
  terms: z.array(z.object({ label: z.string().trim().min(1).max(120), percent: zPct })).max(12),
});

export const setClientInput = z.object({ estimateId: zId, clientId: zId });
export const versionIdInput = z.object({ versionId: zId });
export const estimateIdInput = z.object({ estimateId: zId });
export const returnInput = z.object({ versionId: zId, reason: zReason });
export const templateInput = z.object({ versionId: zId, title: z.string().trim().min(2).max(200) });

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
