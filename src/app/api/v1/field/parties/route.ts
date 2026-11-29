import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { partyOptions } from "@/modules/inventory/repo";

export const dynamic = "force-dynamic";

/** GET /api/v1/field/parties — active suppliers and contractors for the movement form. */
export const GET = route(async () => {
  const ctx = await requireFieldCtx();
  return ok(await partyOptions(ctx));
});
