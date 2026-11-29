import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { purchaseRequestInput } from "@/modules/inventory/schema";
import { createPurchaseRequest } from "@/modules/inventory/service";

export const dynamic = "force-dynamic";

/** POST /api/v1/field/purchase-requests — ask for materials for a site (idempotent by clientMutationId). */
export const POST = route(async (req) => {
  const ctx = await requireFieldCtx();
  const r = await createPurchaseRequest(ctx, purchaseRequestInput.parse(await req.json()));
  return ok(r, r.replay ? 200 : 201);
});
