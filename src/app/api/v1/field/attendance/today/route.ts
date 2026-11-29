import { z } from "zod";
import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { fieldToday } from "@/modules/attendance/repo";

export const dynamic = "force-dynamic";

const q = z.object({
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});

/** GET /api/v1/field/attendance/today[?lat&lng] — sites nearest first (distances only), open session, pending ping. */
export const GET = route(async (req) => {
  const ctx = await requireFieldCtx();
  const p = q.parse(Object.fromEntries(new URL(req.url).searchParams));
  return ok(await fieldToday(ctx, p.lat !== undefined && p.lng !== undefined ? { lat: p.lat, lng: p.lng } : null));
});
