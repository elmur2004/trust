import { requireCtx } from "@/lib/auth/session";
import { ok, route } from "@/lib/http/route";
import { pushSubscriptionInput, subscribePush } from "@/modules/notifications/push";

export const dynamic = "force-dynamic";

/** POST /api/push/subscribe — stores (or moves to this user) this browser's push subscription. Any signed-in user. */
export const POST = route(async (req) => {
  const ctx = await requireCtx();
  return ok(await subscribePush(ctx, pushSubscriptionInput.parse(await req.json())), 201);
});
