import { requireCtx } from "@/lib/auth/session";
import { ok, route } from "@/lib/http/route";
import { testPush } from "@/modules/notifications/push";

export const dynamic = "force-dynamic";

/** POST /api/push/test — a real push to the caller's own browsers; { sent } says whether it went out. */
export const POST = route(async () => ok(await testPush(await requireCtx())));
