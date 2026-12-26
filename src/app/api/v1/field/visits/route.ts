import { requireCtx } from "@/lib/auth/session";
import { ok, route } from "@/lib/http/route";
import { myVisits } from "@/modules/crm/repo";

export const dynamic = "force-dynamic";

/** GET /api/v1/field/visits — the visits on me (engineer or designer; the phone keeps the answer for no signal). */
export const GET = route(async () => ok(await myVisits(await requireCtx())));
