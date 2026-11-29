import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { submitReport } from "@/modules/reports/service";

export const dynamic = "force-dynamic";

/** POST /api/v1/field/reports — submit or edit (before review) the day's report for one site. 201, 200 on replay. */
export const POST = route(async (req) => {
  const ctx = await requireFieldCtx();
  const r = await submitReport(ctx, await req.json());
  return ok(r, r.replay ? 200 : 201);
});
