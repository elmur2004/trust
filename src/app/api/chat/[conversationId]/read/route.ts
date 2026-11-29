import { z } from "zod";
import { requireCtx } from "@/lib/auth/session";
import { ok, route } from "@/lib/http/route";
import { markRead } from "@/modules/chat/service";

export const dynamic = "force-dynamic";

/** POST …/read — everything up to now is read. */
export const POST = route<{ conversationId: string }>(async (_req, { params }) => {
  const ctx = await requireCtx();
  const { conversationId } = z.object({ conversationId: z.string().min(1).max(64) }).parse(await params);
  return ok(await markRead(ctx, conversationId));
});
