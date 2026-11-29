import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { planCheckInput } from "@/modules/inventory/schema";
import { planCheck } from "@/modules/inventory/service";

export const dynamic = "force-dynamic";

/** GET /api/v1/field/stock/plan-check?projectId&materialId&qty&unitId — on-hand, remaining and over-plan before submit. */
export const GET = route(async (req) => {
  const ctx = await requireFieldCtx();
  const i = planCheckInput.parse(Object.fromEntries(new URL(req.url).searchParams));
  return ok(await planCheck(ctx, i));
});
