"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import { supplierReceipts, supplierReturns } from "./repo";
import { attachScanInput, billInput, voidBillInput } from "./schema";
import { attachScan, recordBill, voidBill } from "./service";

/** A bill moves project cost and store value: finance, the sites and the stores all read them. */
const refresh = () => {
  revalidatePath("/finance", "layout");
  revalidatePath("/projects", "layout");
  revalidatePath("/inventory", "layout");
};

export const recordBillAction = defineAction(billInput, async (ctx, i) => {
  const r = await recordBill(ctx, i);
  refresh();
  return r;
});

export const voidBillAction = defineAction(voidBillInput, async (ctx, i) => {
  const r = await voidBill(ctx, i);
  refresh();
  return r;
});

export const attachScanAction = defineAction(attachScanInput, async (ctx, i) => {
  const r = await attachScan(ctx, i);
  refresh();
  return r;
});

export const supplierReceiptsAction = defineAction(z.object({ supplierId: z.string().min(1).max(64) }), (ctx, i) =>
  supplierReceipts(ctx, i.supplierId),
);

export const supplierReturnsAction = defineAction(z.object({ supplierId: z.string().min(1).max(64) }), (ctx, i) =>
  supplierReturns(ctx, i.supplierId),
);
