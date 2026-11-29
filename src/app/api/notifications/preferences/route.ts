import { requireCtx } from "@/lib/auth/session";
import { ok, route } from "@/lib/http/route";
import { myPreferences, setPreference } from "@/modules/notifications/inbox";

export const dynamic = "force-dynamic";

export const GET = route(async () => ok(await myPreferences(await requireCtx())));

/** POST { group, inApp, push } — mandatory groups (approvals, attendance) are refused with 422. */
export const POST = route(async (req) => ok(await setPreference(await requireCtx(), await req.json())));
