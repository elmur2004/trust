import { requireCtx } from "@/lib/auth/session";
import { ok, route } from "@/lib/http/route";

export const dynamic = "force-dynamic";

/** GET /api/push/key — the VAPID public key (null when push is not configured). */
export const GET = route(async () => {
  await requireCtx();
  return ok({ publicKey: process.env.VAPID_PUBLIC_KEY ?? null });
});
