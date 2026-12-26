import { z } from "zod";
import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { cancelPurchaseRequest } from "@/modules/inventory/service";

export const dynamic = "force-dynamic";

/** POST /api/v1/field/purchase-requests/:requestId/cancel — withdraw a pending request (a repeat is not an error). */
export const POST = route<{ requestId: string }>(async (_req, { params }) => {
  const ctx = await requireFieldCtx();
  const { requestId } = z.object({ requestId: z.string().min(1).max(64) }).parse(await params);
  return ok(await cancelPurchaseRequest(ctx, requestId));
});
