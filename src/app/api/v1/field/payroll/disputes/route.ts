import { requireCtx } from "@/lib/auth/session";
import { ok, route } from "@/lib/http/route";
import { openDispute } from "@/modules/payroll/service";

export const dynamic = "force-dynamic";

/** POST /api/v1/field/payroll/disputes — dispute a line of one's own payslip (outbox-able; 201, 200 on replay). */
export const POST = route(async (req) => {
  const ctx = await requireCtx();
  const r = await openDispute(ctx, await req.json());
  return ok(r, r.replay ? 200 : 201);
});
