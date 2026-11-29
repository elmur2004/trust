"use server";
import { revalidatePath } from "next/cache";
import { bulkAcceptInput, reviewInput } from "@/modules/tasks/schema";
import { defineAction } from "@/lib/actions/define-action";
import * as svc from "./service";

export const reviewReportAction = defineAction(reviewInput, async (ctx, i) => {
  const r = await svc.reviewReport(ctx, i);
  revalidatePath("/reports", "layout");
  return r;
});

export const bulkAcceptAction = defineAction(bulkAcceptInput, async (ctx, i) => {
  const r = await svc.bulkAccept(ctx, i);
  revalidatePath("/reports", "layout");
  return r;
});
