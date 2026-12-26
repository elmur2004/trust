import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { suggestFromSite } from "@/modules/media/gallery";

export const dynamic = "force-dynamic";

/** POST /api/v1/field/media/suggest — "رشّحها للعميل" from the outbox; setting the same state twice is harmless. */
export const POST = route(async (req) => {
  const ctx = await requireFieldCtx();
  return ok(await suggestFromSite(ctx, await req.json()));
});
