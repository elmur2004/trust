/** Zod schemas of supplier bills (فواتير الموردين). Amounts are decimal strings; only money.ts rounds. */
import { z } from "zod";
import { zMoney, zMoneyPositive, zQty } from "@/lib/money";

const id = z.string().min(1).max(64);
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

export const billInput = z.object({
  supplierId: id,
  /** The supplier's own number, as printed. */
  number: optText(60),
  date: z.iso.date(),
  /** The total as printed; the lines may add up to less (delivery, goods without a receipt), never more. */
  total: zMoneyPositive,
  note: optText(1000),
  assetId: id.optional().nullable(),
  clientMutationId: z.string().uuid(),
  lines: z
    .array(
      z.object({
        movementId: id,
        amount: zMoney,
        /** What the form said the supplier had taken back of it (base units): refused when that changed meanwhile. */
        returnedSeen: zQty.default("0"),
      }),
    )
    .max(200)
    .refine((ls) => new Set(ls.map((l) => l.movementId)).size === ls.length, { message: "BILL_DUPLICATE_LINE" }),
});
export type BillInput = z.input<typeof billInput>;

export const voidBillInput = z.object({ billId: id, reason: z.string().trim().min(3).max(500) });
export const attachScanInput = z.object({ billId: id, assetId: id });
