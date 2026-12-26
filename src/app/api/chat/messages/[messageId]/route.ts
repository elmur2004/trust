import { z } from "zod";
import { requireCtx } from "@/lib/auth/session";
import { ok, route } from "@/lib/http/route";
import { deleteMessage, editMessage } from "@/modules/chat/service";

export const dynamic = "force-dynamic";

const params = z.object({ messageId: z.string().min(1).max(64) });

/** PATCH { body } — edit within the window (author). */
export const PATCH = route<{ messageId: string }>(async (req, { params: p }) => {
  const ctx = await requireCtx();
  const { messageId } = params.parse(await p);
  const { body } = (await req.json()) as { body?: unknown };
  return ok(await editMessage(ctx, { messageId, body }));
});

/** DELETE [{ reason }] — tombstone (author within the window; owner/manager any time, with a reason for others'). */
export const DELETE = route<{ messageId: string }>(async (req, { params: p }) => {
  const ctx = await requireCtx();
  const { messageId } = params.parse(await p);
  const { reason } = (await req.json().catch(() => ({}))) as { reason?: unknown };
  return ok(await deleteMessage(ctx, { messageId, reason }));
});
