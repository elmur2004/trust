"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import * as svc from "./service";

const id = z.string().min(1).max(64);
const refresh = () => revalidatePath("/custody", "layout");

export const reviewSpendsAction = defineAction(
  z.object({
    txIds: z.array(id).min(1).max(200),
    seen: z.record(z.string(), z.string().max(40)),
    decision: z.enum(["APPROVE", "REJECT"]),
    reason: z.string().max(500).optional().nullable(),
  }),
  async (ctx, i) => {
    const r = await svc.reviewSpends(ctx, i);
    refresh();
    return r;
  },
);

const cash = z.object({
  employeeId: id,
  amount: z.string().min(1).max(20),
  note: z.string().max(500).optional().nullable(),
  clientMutationId: z.string().uuid().optional().nullable(),
});

export const advanceAction = defineAction(cash, async (ctx, i) => {
  const r = await svc.recordAdvance(ctx, i);
  refresh();
  return r;
});

export const returnAction = defineAction(cash, async (ctx, i) => {
  const r = await svc.recordReturn(ctx, i);
  refresh();
  return r;
});

export const correctAction = defineAction(z.object({ txId: id, note: z.string().max(500) }), async (ctx, i) => {
  const r = await svc.correctTx(ctx, i);
  refresh();
  return r;
});

export const settleAction = defineAction(
  z.object({ employeeId: id, note: z.string().max(500).optional().nullable() }),
  async (ctx, i) => {
    const r = await svc.settle(ctx, i);
    refresh();
    return r;
  },
);
