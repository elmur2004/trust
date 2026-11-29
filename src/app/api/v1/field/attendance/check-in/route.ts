import { requireFieldCtx } from "@/lib/auth/field";
import { route } from "@/lib/http/route";
import { attemptResponse, readAttempt, requestMeta } from "@/modules/attendance/http";
import { checkIn } from "@/modules/attendance/service";

export const dynamic = "force-dynamic";

/** POST /api/v1/field/attendance/check-in — multipart (payload + selfie + site). Online only; server time is official. */
export const POST = route(async (req) => {
  const receivedAt = new Date(); // before reading the body: a slow upload must not expire the nonce
  const ctx = await requireFieldCtx();
  const a = await readAttempt(req);
  return attemptResponse(await checkIn(ctx, a.input, { selfie: a.selfie, site: a.site }, requestMeta(req, receivedAt)));
});
