import { z } from "zod";
import { requireCtx } from "@/lib/auth/session";
import { ok, route } from "@/lib/http/route";
import { messagesPage } from "@/modules/chat/repo";
import { sendMessage } from "@/modules/chat/service";

export const dynamic = "force-dynamic";

const params = z.object({ conversationId: z.string().min(1).max(64) });

/** GET …/messages[?after=<id>] — the last page, or what came after a message (SSE follow-up and 15 s polling). */
export const GET = route<{ conversationId: string }>(async (req, { params: p }) => {
  const ctx = await requireCtx();
  const { conversationId } = params.parse(await p);
  const after = new URL(req.url).searchParams.get("after");
  return ok(await messagesPage(ctx, conversationId, { after }));
});

/** POST …/messages — send (idempotent by clientMutationId; 201, 200 on replay). */
export const POST = route<{ conversationId: string }>(async (req, { params: p }) => {
  const ctx = await requireCtx();
  const { conversationId } = params.parse(await p);
  const body = (await req.json()) as Record<string, unknown>;
  const r = await sendMessage(ctx, { ...body, conversationId });
  return ok(r, r.replay ? 200 : 201);
});
