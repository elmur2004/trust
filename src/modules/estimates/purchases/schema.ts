import { z } from "zod";
import { zMoney, zMoneyPositive, zQtyPositive, zRate } from "@/lib/money";

const zId = z.string().min(1).max(64);
const zText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullish();
const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: "INVALID_DATE" });
const zOptDate = zDate.nullish().or(z.literal("").transform(() => null));

export const PURCHASE_KINDS = ["INVOICE", "RETURN", "DEPOSIT"] as const;
export const PURCHASE_STATES = ["COUNTED", "DUPLICATE", "NO_VALUE", "OUT_OF_SCOPE"] as const;
export const PURCHASE_METHODS = ["CASH", "BANK_TRANSFER", "INSTAPAY", "CHEQUE", "ONLINE"] as const;

export const purchaseInput = z.object({
  id: zId.nullish(),
  /** A new paper is recorded once, however often the form is sent. */
  clientMutationId: z.uuid().nullish(),
  /** The paper as the form opened it (`updatedAt`): 409 when somebody saved it since. */
  seen: z.string().max(40).nullish(),
  estimateId: zId,
  kind: z.enum(PURCHASE_KINDS),
  state: z.enum(PURCHASE_STATES).default("COUNTED"),
  supplierName: z.string().trim().min(2).max(120),
  number: zText(60),
  date: zOptDate,
  /** What the paper comes to after its discount; left out = the sum of its lines. */
  netTotal: zMoney.nullish().or(z.literal("").transform(() => null)),
  note: zText(500),
  assetId: zId.nullish(),
  lines: z
    .array(
      z.object({
        code: zText(60),
        descriptionAr: z.string().trim().min(1).max(300),
        unitCode: zText(20),
        qty: zQtyPositive,
        unitPrice: zRate,
        lineKey: zId.nullish(),
      }),
    )
    .max(200),
});
export type PurchaseInput = z.output<typeof purchaseInput>;

export const paymentInput = z.object({
  purchaseId: zId,
  clientMutationId: z.uuid().nullish(),
  date: zDate,
  amount: zMoneyPositive,
  method: z.enum(PURCHASE_METHODS).nullish(),
  reference: zText(120),
  note: zText(300),
});
export type PaymentInput = z.output<typeof paymentInput>;

export const purchaseIdInput = z.object({ purchaseId: zId });
export const paymentIdInput = z.object({ paymentId: zId });
export const clientMaterialsInput = z.object({ lineId: zId, amount: zMoney });
