import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { pushSubscriptionInput } from "@/modules/attendance/schema";
import { subscribePush } from "@/modules/attendance/service";

export const dynamic = "force-dynamic";

/** POST /api/v1/field/push/subscribe — stores (or moves to this user) a browser push subscription. */
export const POST = route(async (req) => {
  const ctx = await requireFieldCtx();
  return ok(await subscribePush(ctx, pushSubscriptionInput.parse(await req.json())), 201);
});
