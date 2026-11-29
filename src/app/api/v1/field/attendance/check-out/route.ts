import { requireFieldCtx } from "@/lib/auth/field";
import { route } from "@/lib/http/route";
import { attemptResponse, readAttempt, requestMeta } from "@/modules/attendance/http";
import { checkOut } from "@/modules/attendance/service";

export const dynamic = "force-dynamic";

/** POST /api/v1/field/attendance/check-out — multipart (payload + selfie + site). Online only; server time is official. */
export const POST = route(async (req) => {
  const receivedAt = new Date(); // before reading the body: a slow upload must not expire the nonce
  const ctx = await requireFieldCtx();
  const a = await readAttempt(req);
  return attemptResponse(
    await checkOut(ctx, a.input, { selfie: a.selfie, site: a.site }, requestMeta(req, receivedAt)),
  );
});
