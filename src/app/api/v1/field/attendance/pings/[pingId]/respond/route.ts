import { z } from "zod";
import { requireFieldCtx } from "@/lib/auth/field";
import { route } from "@/lib/http/route";
import { attemptResponse, readAttempt, requestMeta } from "@/modules/attendance/http";
import { respondToPing } from "@/modules/attendance/service";

export const dynamic = "force-dynamic";

/** POST /api/v1/field/attendance/pings/:pingId/respond — "confirm your location" answer (payload + site photo). */
export const POST = route<{ pingId: string }>(async (req, { params }) => {
  const receivedAt = new Date();
  const ctx = await requireFieldCtx();
  const { pingId } = z.object({ pingId: z.string().min(1).max(64) }).parse(await params);
  const a = await readAttempt(req);
  return attemptResponse(await respondToPing(ctx, pingId, a.input, { site: a.site }, requestMeta(req, receivedAt)));
});
