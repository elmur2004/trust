"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import { recordChangeOrderDecision } from "@/modules/projects/change-orders";

/** The client accepts or rejects a submitted change order in the portal (phase 7 Q13). */
export const clientChangeOrderDecisionAction = defineAction(
  z.object({
    projectId: z.string().min(1).max(64),
    changeOrderId: z.string().min(1).max(64),
    decision: z.enum(["APPROVED", "REJECTED"]),
    rejectReason: z.string().trim().max(1000).optional().nullable(),
  }),
  async (ctx, i) => {
    await recordChangeOrderDecision(ctx, i);
    revalidatePath(`/portal/${i.projectId}/estimate`);
    return { status: i.decision };
  },
);
