import { z } from "zod";
import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { editSpend } from "@/modules/custody/service";

export const dynamic = "force-dynamic";

/** PUT — correct one's own PENDING spend (outbox-able: a new receipt photo is queued first; safe to replay). */
export const PUT = route<{ txId: string }>(async (req, { params }) => {
  const ctx = await requireFieldCtx();
  const { txId } = z.object({ txId: z.string().min(1).max(64) }).parse(await params);
  const body = (await req.json()) as Record<string, unknown>;
  return ok(await editSpend(ctx, { ...body, txId }));
});
