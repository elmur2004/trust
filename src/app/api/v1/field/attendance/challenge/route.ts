import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { challengeInput } from "@/modules/attendance/schema";
import { issueChallenge } from "@/modules/attendance/service";

export const dynamic = "force-dynamic";

/** POST /api/v1/field/attendance/challenge — one-time nonce (TTL from settings) for the next attempt. */
export const POST = route(async (req) => {
  const ctx = await requireFieldCtx();
  return ok(await issueChallenge(ctx, challengeInput.parse(await req.json())), 201);
});
