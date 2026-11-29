import { z } from "zod";
import { zMoney, zQtyPositive, zRate } from "@/lib/money";

export const zId = z.string().min(1).max(64);
const zOpt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullish();
const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: "INVALID_DATE" });

export const BASES = ["FIXED", "PER_M2", "PER_VISIT"] as const;
export const SERVICE_CODES = ["SITE_VISIT", "ESTIMATE_PREP", "CONSULTATION", "DESIGN_2D", "DESIGN_3D"] as const;

export const serviceInput = z
  .object({
    id: zId.optional(),
    code: z
      .enum(SERVICE_CODES)
      .nullish()
      .or(z.literal("").transform(() => null)),
    nameAr: z.string().trim().min(2).max(120),
    nameEn: zOpt(120),
    basis: z.enum(BASES).default("FIXED"),
    defaultPrice: zMoney,
    isFree: z.boolean().default(false),
    sortOrder: z.number().int().min(0).max(1000).default(0),
  })
  .transform((v) => (v.isFree ? { ...v, defaultPrice: "0" } : v));
export type ServiceInput = z.output<typeof serviceInput>;

export const createQuotationInput = z.object({
  clientId: zId,
  fromVisitId: zId.optional(),
  serviceIds: z.array(zId).max(20).default([]),
});

export const headerInput = z.object({
  quotationId: zId,
  expectedRevision: z.number().int().min(0),
  validUntil: zDate.nullish().or(z.literal("").transform(() => null)),
  terms: zOpt(8000),
  discount: zMoney.optional(),
  discountReason: zOpt(500),
});
export type QuotationHeaderInput = z.output<typeof headerInput>;

export const lineInput = z.object({
  quotationId: zId,
  serviceId: zId.nullish(),
  description: zOpt(300),
  qty: zQtyPositive,
  unitPrice: zRate.optional(),
});
export type QuotationLineInput = z.output<typeof lineInput>;

export const updateLineInput = z.object({
  lineId: zId,
  description: z.string().trim().min(2).max(300).optional(),
  qty: zQtyPositive.optional(),
  unitPrice: zRate.optional(),
});

export const quotationIdInput = z.object({ quotationId: zId });
export const lineIdInput = z.object({ lineId: zId });
export const decisionInput = z
  .object({ quotationId: zId, decision: z.enum(["ACCEPTED", "REJECTED"]), reason: zOpt(500) })
  .refine((v) => v.decision === "ACCEPTED" || (v.reason && v.reason.length >= 3), {
    message: "REASON_REQUIRED",
    path: ["reason"],
  });

export const listFilter = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(["DRAFT", "SENT", "ACCEPTED", "REJECTED", "EXPIRED", "INVOICED"]).optional(),
  clientId: zId.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type QuotationListFilter = z.output<typeof listFilter>;
