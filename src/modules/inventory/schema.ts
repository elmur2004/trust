/** Zod schemas for stock writes (staff actions and the field API share them). */
import { z } from "zod";
import { zQtyPositive, zRate } from "@/lib/money";
import { FIELD_TYPES } from "./ledger";

const id = z.string().min(1).max(64);
const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

export const movementInput = z.object({
  projectId: id,
  type: z.enum([...FIELD_TYPES, "ADJUST_IN", "ADJUST_OUT"]),
  materialId: id,
  qty: zQtyPositive,
  unitId: id,
  unitCost: zRate.optional().nullable(),
  supplierId: id.optional().nullable(),
  clientSupplied: z.boolean().optional().default(false),
  contractorId: id.optional().nullable(),
  reason: optText(500),
  /** Reason for receiving more than the plan (required when the receipt is over plan). */
  varianceReason: optText(500),
  purchaseRequestId: id.optional().nullable(),
  /** Photo of the goods / delivery note (RECEIPT) or of the damage (WRITE_OFF): a media id (office upload)… */
  photoAssetId: id.optional().nullable(),
  /** …or the clientMutationId of a photo the phone queued just before this movement. */
  photoMutationId: z.string().uuid().optional().nullable(),
  /** Why there is no photo (at least 3 characters, kept on the movement). */
  noPhotoReason: optText(300),
  signatureAssetId: id.optional().nullable(),
  signatureMutationId: z.string().uuid().optional().nullable(),
  clientMutationId: z.string().uuid().optional().nullable(),
  capturedAt: z.iso.datetime({ offset: true }).optional().nullable(),
});
export type MovementInput = z.input<typeof movementInput>;

export const reverseInput = z.object({ movementId: id, reason: text(500).min(3) });

export const transferInput = z.object({
  fromProjectId: id,
  toProjectId: id,
  materialId: id,
  qty: zQtyPositive,
  unitId: id,
  reason: optText(500),
  clientMutationId: z.string().uuid().optional().nullable(),
  capturedAt: z.iso.datetime({ offset: true }).optional().nullable(),
});
export type TransferInput = z.input<typeof transferInput>;

export const confirmTransferInput = z.object({ movementId: id, varianceReason: optText(500) });
export const rejectTransferInput = z.object({ movementId: id, reason: text(500).min(3) });

export const purchaseRequestInput = z.object({
  projectId: id,
  neededBy: z.iso.date().optional().nullable(),
  note: optText(1000),
  lines: z
    .array(z.object({ materialId: id, qty: zQtyPositive, unitId: id, reason: optText(500) }))
    .min(1)
    .max(100),
  clientMutationId: z.string().uuid().optional().nullable(),
  capturedAt: z.iso.datetime({ offset: true }).optional().nullable(),
});
export type PurchaseRequestInput = z.input<typeof purchaseRequestInput>;

/** A request the manager returned, edited by its requester and sent again. */
export const resubmitRequestInput = purchaseRequestInput.extend({ requestId: id });
export type ResubmitRequestInput = z.input<typeof resubmitRequestInput>;

export const planCheckInput = z.object({ projectId: id, materialId: id, qty: zQtyPositive, unitId: id });
