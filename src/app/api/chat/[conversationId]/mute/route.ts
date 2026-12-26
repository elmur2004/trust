import { z } from "zod";
import { requireCtx } from "@/lib/auth/session";
import { ok, route } from "@/lib/http/route";
import { setMuted } from "@/modules/chat/service";

export const dynamic = "force-dynamic";

/** POST …/mute { muted } — no push from this chat for me (it still counts as unread). */
export const POST = route<{ conversationId: string }>(async (req, { params }) => {
  const ctx = await requireCtx();
  const { conversationId } = z.object({ conversationId: z.string().min(1).max(64) }).parse(await params);
  const { muted } = (await req.json()) as { muted?: unknown };
  return ok(await setMuted(ctx, { conversationId, muted }));
});
