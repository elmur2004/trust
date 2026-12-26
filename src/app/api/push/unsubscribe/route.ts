import { requireCtx } from "@/lib/auth/session";
import { ok, route } from "@/lib/http/route";
import { pushEndpointInput, unsubscribePush } from "@/modules/notifications/push";

export const dynamic = "force-dynamic";

/** POST /api/push/unsubscribe — turns this browser's notifications off (own subscription only). */
export const POST = route(async (req) => {
  const ctx = await requireCtx({ allowPasswordChange: true }); // sign-out from the forced password page too
  const { endpoint } = pushEndpointInput.parse(await req.json());
  return ok(await unsubscribePush(ctx, endpoint));
});
