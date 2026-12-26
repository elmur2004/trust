import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { pushEndpointInput, unsubscribePush } from "@/modules/notifications/push";

export const dynamic = "force-dynamic";

/** POST /api/v1/field/push/unsubscribe — disables this browser's subscription. */
export const POST = route(async (req) => {
  const ctx = await requireFieldCtx();
  const { endpoint } = pushEndpointInput.parse(await req.json());
  return ok(await unsubscribePush(ctx, endpoint));
});
