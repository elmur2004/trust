/** Zod schemas for project, change-order and contractor writes. */
import { z } from "zod";
import { D, zMoney, zPct, zQty, zRate } from "@/lib/money";
import { PROJECT_STATUSES } from "./status";

const id = z.string().min(1).max(64);
const optId = id
  .optional()
  .nullable()
  .or(z.literal("").transform(() => null));
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: "INVALID_DATE" });
const optYmd = ymd
  .optional()
  .nullable()
  .or(z.literal("").transform(() => null));

/** Decimal-degree coordinate as a string with up to 7 dp. */
const coord = (min: number, max: number) =>
  z
    .string()
    .trim()
    .regex(/^-?\d{1,3}(\.\d{1,7})?$/, { message: "INVALID_COORD" })
    .refine((v) => Number(v) >= min && Number(v) <= max, { message: "INVALID_COORD" });

export const geofence = z.object({
  lat: coord(-90, 90),
  lng: coord(-180, 180),
  radiusM: z.coerce.number().int().min(20).max(1000),
});

export const createProjectInput = z
  .object({
    fromVersionId: optId,
    clientId: optId,
    name: z.string().trim().min(2).max(200).optional().nullable(),
    address: optText(500),
    regionId: optId,
    lat: coord(-90, 90)
      .optional()
      .nullable()
      .or(z.literal("").transform(() => null)),
    lng: coord(-180, 180)
      .optional()
      .nullable()
      .or(z.literal("").transform(() => null)),
    radiusM: z.coerce.number().int().min(20).max(1000).optional().nullable(),
    startDate: optYmd,
    plannedEndDate: optYmd,
  })
  .refine((v) => !!v.fromVersionId || !!v.clientId, { message: "CLIENT_REQUIRED", path: ["clientId"] })
  .refine((v) => !!v.fromVersionId || !!v.name, { message: "NAME_REQUIRED", path: ["name"] })
  .refine((v) => (v.lat == null) === (v.lng == null), { message: "INVALID_COORD", path: ["lat"] });
export type CreateProjectInput = z.input<typeof createProjectInput>;

export const updateProjectInput = z
  .object({
    projectId: id,
    name: z.string().trim().min(2).max(200),
    address: optText(500),
    regionId: optId,
    lat: coord(-90, 90)
      .nullable()
      .or(z.literal("").transform(() => null)),
    lng: coord(-180, 180)
      .nullable()
      .or(z.literal("").transform(() => null)),
    radiusM: z.coerce.number().int().min(20).max(1000),
    startDate: optYmd,
    plannedEndDate: optYmd,
  })
  .refine((v) => (v.lat == null) === (v.lng == null), { message: "INVALID_COORD", path: ["lat"] })
  .refine((v) => !v.startDate || !v.plannedEndDate || v.plannedEndDate >= v.startDate, {
    message: "END_BEFORE_START",
    path: ["plannedEndDate"],
  });
export type UpdateProjectInput = z.input<typeof updateProjectInput>;

export const setStatusInput = z.object({ projectId: id, to: z.enum(PROJECT_STATUSES), note: optText(500) });

export const memberInput = z.object({
  projectId: id,
  userId: id,
  role: z.enum(["MANAGER", "SITE_ENGINEER", "STOREKEEPER", "CLIENT", "ACCOUNTANT"]),
});

export const removeMemberInput = z.object({ projectId: id, userId: id });

export const cancelProjectInput = z.object({
  projectId: id,
  reason: z.string().trim().min(3, { message: "REASON_REQUIRED" }).max(500),
});

export const linkPlanInput = z.object({ projectId: id, versionId: id });

// ── change orders ──
export const createChangeOrderInput = z.object({
  projectId: id,
  title: z.string().trim().min(2).max(200),
  reason: optText(1000),
});

export const changeOrderLineInput = z
  .object({
    changeOrderId: id,
    catalogItemId: optId,
    estimateLineId: optId,
    descriptionAr: optText(300),
    unitCode: optText(20),
    qtyDelta: zQty.or(z.string().regex(/^-\d{1,11}(\.\d{1,3})?$/)),
    unitPrice: zRate
      .optional()
      .nullable()
      .or(z.literal("").transform(() => null)),
  })
  .refine((v) => !(v.catalogItemId && v.estimateLineId), { message: "ONE_SOURCE", path: ["catalogItemId"] })
  .refine((v) => !!v.catalogItemId || !!v.estimateLineId || (!!v.descriptionAr && !!v.unitCode && !!v.unitPrice), {
    message: "FREE_LINE_FIELDS",
    path: ["descriptionAr"],
  });
export type ChangeOrderLineInput = z.input<typeof changeOrderLineInput>;

export const updateChangeOrderLineInput = z.object({
  lineId: id,
  qtyDelta: zQty.or(z.string().regex(/^-\d{1,11}(\.\d{1,3})?$/)),
  unitPrice: zRate
    .optional()
    .nullable()
    .or(z.literal("").transform(() => null)),
});

export const changeOrderDecisionInput = z
  .object({
    changeOrderId: id,
    decision: z.enum(["APPROVED", "REJECTED"]),
    rejectReason: optText(1000),
  })
  .refine((v) => v.decision === "APPROVED" || !!v.rejectReason, { message: "REASON_REQUIRED", path: ["rejectReason"] });

export const changeOrderHeaderInput = z.object({
  changeOrderId: id,
  title: z.string().trim().min(2).max(200),
  reason: optText(1000),
  supervisionPct: zPct,
});

// ── contractors ──
export const assignmentInput = z
  .object({
    projectId: id,
    contractorId: id,
    trade: z.string().trim().min(2).max(100),
    basis: z.enum(["PER_UNIT", "LUMPSUM", "DAILY"]),
    agreedRate: zRate
      .optional()
      .nullable()
      .or(z.literal("").transform(() => null)),
    agreedTotal: zMoney
      .optional()
      .nullable()
      .or(z.literal("").transform(() => null)),
    /** Held back from the value of the contractor's work until the assignment ends (خصم لحين التسليم). */
    retentionPct: zPct.optional().or(z.literal("").transform(() => undefined)),
    startedAt: optYmd,
    note: optText(500),
  })
  .refine((v) => (v.basis === "LUMPSUM" ? !!v.agreedTotal : !!v.agreedRate), {
    message: "BASIS_AMOUNT_REQUIRED",
    path: ["agreedRate"],
  });
export type AssignmentInput = z.input<typeof assignmentInput>;

export const endAssignmentInput = z.object({ assignmentId: id, endedAt: ymd });

export const contractorPaymentInput = z.object({
  projectId: id,
  contractorId: id,
  amount: zMoney.refine((v) => D(v).gt(0), { message: "AMOUNT_POSITIVE" }),
  method: z.enum(["CASH", "BANK_TRANSFER", "INSTAPAY", "CHEQUE", "ONLINE"]),
  paidAt: ymd,
  note: optText(500),
  /** Photo or scan of the transfer, InstaPay screen, cheque or cash voucher. Required unless paid in cash. */
  receiptAssetId: optId,
  /** Phase 9: a retried submit records the payment once. */
  clientMutationId: z.string().uuid().optional().nullable(),
});
export type ContractorPaymentInput = z.input<typeof contractorPaymentInput>;

export const voidPaymentInput = z.object({ paymentId: id, reason: z.string().trim().min(3).max(500) });
