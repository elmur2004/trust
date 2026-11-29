import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/field/push/key — the VAPID public key (null when push is not configured). */
export const GET = route(async () => {
  await requireFieldCtx();
  return ok({ publicKey: process.env.VAPID_PUBLIC_KEY ?? null });
});
