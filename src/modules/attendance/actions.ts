"use server";
import { revalidatePath } from "next/cache";
import { defineAction } from "@/lib/actions/define-action";
import { closeSessionInput, decideExceptionInput } from "./schema";
import * as svc from "./service";

export const decideExceptionAction = defineAction(decideExceptionInput, async (ctx, i) => {
  const r = await svc.decideException(ctx, i);
  revalidatePath("/attendance", "layout");
  return r;
});

export const closeSessionAction = defineAction(closeSessionInput, async (ctx, i) => {
  const r = await svc.closeSessionAsManager(ctx, i);
  revalidatePath("/attendance", "layout");
  return r;
});
