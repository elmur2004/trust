import { z } from "zod";
import { requireCtx } from "@/lib/auth/session";
import { ok, route } from "@/lib/http/route";
import { messagesPage } from "@/modules/chat/repo";
import { sendMessage } from "@/modules/chat/service";

export const dynamic = "force-dynamic";

const params = z.object({ conversationId: z.string().min(1).max(64) });

/** GET …/messages[?after=<id>|before=<id>|only=<id>] — the last page, what came after, older history, or one again. */
export const GET = route<{ conversationId: string }>(async (req, { params: p }) => {
  const ctx = await requireCtx();
  const { conversationId } = params.parse(await p);
  const q = new URL(req.url).searchParams;
  return ok(
    await messagesPage(ctx, conversationId, { after: q.get("after"), before: q.get("before"), only: q.get("only") }),
  );
});

/** POST …/messages — send (idempotent by clientMutationId; 201, 200 on replay). */
export const POST = route<{ conversationId: string }>(async (req, { params: p }) => {
  const ctx = await requireCtx();
  const { conversationId } = params.parse(await p);
  const body = (await req.json()) as Record<string, unknown>;
  const r = await sendMessage(ctx, { ...body, conversationId });
  return ok(r, r.replay ? 200 : 201);
});
