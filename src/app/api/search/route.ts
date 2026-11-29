import { requireCtx } from "@/lib/auth/session";
import { ok, route } from "@/lib/http/route";
import { globalSearch } from "@/modules/search/repo";

export const dynamic = "force-dynamic";

/** GET /api/search?q= — Ctrl+K: names and codes the user may see, by source permission and project scope. */
export const GET = route(async (req) => {
  const ctx = await requireCtx();
  return ok(await globalSearch(ctx, new URL(req.url).searchParams.get("q") ?? ""));
});
