import { z } from "zod";
import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { cancelSpend } from "@/modules/custody/service";

export const dynamic = "force-dynamic";

/** POST — cancel one's own PENDING spend. */
export const POST = route<{ txId: string }>(async (_req, { params }) => {
  const ctx = await requireFieldCtx();
  const { txId } = z.object({ txId: z.string().min(1).max(64) }).parse(await params);
  return ok(await cancelSpend(ctx, { txId }));
});
