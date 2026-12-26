import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { transferInput } from "@/modules/inventory/schema";
import { createTransfer } from "@/modules/inventory/service";

export const dynamic = "force-dynamic";

/** POST /api/v1/field/stock/transfers — `stock.transfer` only; idempotent by clientMutationId (201, 200 on replay). */
export const POST = route(async (req) => {
  const ctx = await requireFieldCtx();
  const r = await createTransfer(ctx, transferInput.parse(await req.json()));
  return ok(r, r.replay ? 200 : 201);
});
