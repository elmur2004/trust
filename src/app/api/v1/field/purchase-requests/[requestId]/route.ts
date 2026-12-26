import { z } from "zod";
import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { resubmitRequestInput } from "@/modules/inventory/schema";
import { resubmitPurchaseRequest } from "@/modules/inventory/service";

export const dynamic = "force-dynamic";

/** POST /api/v1/field/purchase-requests/:requestId — edit a returned request and send it again. */
export const POST = route<{ requestId: string }>(async (req, { params }) => {
  const ctx = await requireFieldCtx();
  const { requestId } = z.object({ requestId: z.string().min(1).max(64) }).parse(await params);
  const body = z.record(z.string(), z.unknown()).parse(await req.json());
  return ok(await resubmitPurchaseRequest(ctx, resubmitRequestInput.parse({ ...body, requestId })));
});
