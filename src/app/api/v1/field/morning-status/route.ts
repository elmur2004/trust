import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { morningInput } from "@/modules/attendance/schema";
import { postMorningStatus } from "@/modules/attendance/service";

export const dynamic = "force-dynamic";

/** POST /api/v1/field/morning-status — outbox-able (idempotent by clientMutationId; 201 / 200 on replay). */
export const POST = route(async (req) => {
  const ctx = await requireFieldCtx();
  const r = await postMorningStatus(ctx, morningInput.parse(await req.json()));
  return ok(r, r.replay ? 200 : 201);
});
