import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { myCustody } from "@/modules/custody/repo";
import { recordSpend } from "@/modules/custody/service";

export const dynamic = "force-dynamic";

/** GET /api/v1/field/custody — balance, pending spends, history, sites. */
export const GET = route(async () => {
  const ctx = await requireFieldCtx();
  return ok(await myCustody(ctx));
});

/** POST /api/v1/field/custody — a spend (outbox-able: the receipt photo is queued first; 201, 200 on replay). */
export const POST = route(async (req) => {
  const ctx = await requireFieldCtx();
  const r = await recordSpend(ctx, await req.json());
  return ok(r, r.replay ? 200 : 201);
});
