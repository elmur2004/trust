"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import { decide } from "./service";

const decideInput = z.object({
  requestId: z.string().min(1).max(64),
  decision: z.enum(["APPROVED", "REJECTED", "RETURNED"]),
  comment: z.string().trim().max(1000).nullish(),
});

export const decideAction = defineAction(decideInput, async (ctx, i) => {
  const r = await decide(ctx, i);
  revalidatePath("/approvals");
  revalidatePath("/dashboard");
  revalidatePath("/estimates", "layout");
  return r;
});
