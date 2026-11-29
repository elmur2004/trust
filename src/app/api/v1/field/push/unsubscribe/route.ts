import { z } from "zod";
import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { unsubscribePush } from "@/modules/attendance/service";

export const dynamic = "force-dynamic";

/** POST /api/v1/field/push/unsubscribe — disables this browser's subscription. */
export const POST = route(async (req) => {
  const ctx = await requireFieldCtx();
  const { endpoint } = z.object({ endpoint: z.string().url().max(2000) }).parse(await req.json());
  return ok(await unsubscribePush(ctx, endpoint));
});
