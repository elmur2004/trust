import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { movementInput } from "@/modules/inventory/schema";
import { postMovement } from "@/modules/inventory/service";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/field/stock/movements — receipt, issue, return, return to supplier, write-off (phase 4 Q9:
 * online-only; idempotent by clientMutationId: 201 first time, 200 on replay). Over plan → 422 OVER_PLAN_REASON
 * with details[0].overQty until a varianceReason is sent; then 201 with status PENDING_APPROVAL.
 */
export const POST = route(async (req) => {
  const ctx = await requireFieldCtx();
  const input = movementInput.parse(await req.json());
  const r = await postMovement(ctx, input);
  return ok(r, r.replay ? 200 : 201);
});
