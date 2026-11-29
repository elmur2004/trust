import { z } from "zod";
import { requireCtx } from "@/lib/auth/session";
import { route } from "@/lib/http/route";
import { subscribe } from "@/lib/realtime";
import { conversationFor, markSeen } from "@/modules/chat/service";
import { activeLock } from "@/modules/portal/lock";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/chat/stream?conversationId=… — Server-Sent Events: `message` events carry a message id (the client then
 * fetches `/messages?after=`); a heartbeat every 25 s marks the user live (no push while watching). A client stream
 * gets `locked` and closes the moment the portal locks. Without SSE the client polls every 15 s.
 */
export const GET = route(async (req) => {
  const ctx = await requireCtx();
  const { conversationId } = z
    .object({ conversationId: z.string().min(1).max(64) })
    .parse({ conversationId: new URL(req.url).searchParams.get("conversationId") });
  const c = await conversationFor(ctx, conversationId); // 403 / 423 before the stream opens
  const enc = new TextEncoder();
  let cleanup: (() => void) | null = null;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        cleanup?.();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          close();
        }
      };
      const offMsg = await subscribe("chat_message", (p) => {
        if (p.conversationId === c.id) send("message", { id: p.id });
      });
      const offLock = await subscribe("portal_lock", (p) => {
        if (ctx.role !== "CLIENT" || p.projectId !== c.projectId) return;
        void activeLock(c.projectId).then((lock) => {
          if (lock) {
            send("locked", { projectId: c.projectId });
            close();
          }
        });
      });
      const beat = setInterval(() => {
        void conversationFor(ctx, c.id).then(
          () => {
            send("ping", { t: Date.now() });
            void markSeen(ctx, c.id).catch(() => undefined);
          },
          (e: unknown) => {
            if ((e as { status?: number }).status === 423) send("locked", { projectId: c.projectId });
            close();
          },
        );
      }, 25_000);
      cleanup = () => {
        offMsg();
        offLock();
        clearInterval(beat);
      };
      req.signal.addEventListener("abort", close);
      send("ready", { conversationId: c.id });
      void markSeen(ctx, c.id).catch(() => undefined);
    },
    cancel() {
      cleanup?.();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
});
