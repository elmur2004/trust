import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { requireCtx } from "@/lib/auth/session";
import { Forbidden } from "@/lib/errors";
import { findPlace } from "@/lib/geocode";
import { ok, route } from "@/lib/http/route";

export const dynamic = "force-dynamic";

const body = z.object({ q: z.string().trim().min(1).max(2000) });

/**
 * POST /api/geo {q} — a pasted map link or coordinates → { point }, an address → { places }. For whoever places a site
 * or a client's visit on the map.
 */
export const POST = route(async (req) => {
  const ctx = await requireCtx();
  if (!can(ctx, "project.manage") && !can(ctx, "client.manage")) throw Forbidden();
  return ok(await findPlace(ctx.userId, body.parse(await req.json()).q));
});
