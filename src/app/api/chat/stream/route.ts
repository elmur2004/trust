import { z } from "zod";
import { requireCtx } from "@/lib/auth/session";
import { route } from "@/lib/http/route";
import { subscribe } from "@/lib/realtime";
import { conversationFor, markSeen } from "@/modules/chat/service";
import { streamAccess } from "@/modules/chat/stream-access";
import { activeLock } from "@/modules/portal/lock";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/chat/stream?conversationId=… — Server-Sent Events: `message` events carry a message id (the client then
 * fetches it or `/messages?after=`), `read` events say somebody read; a heartbeat every 25 s checks access again with
 * fresh data (`closed` and the stream ends on failure) and marks the user live (no push while watching; the page closes
 * the stream while its tab is hidden). A client stream gets `locked` and closes the moment the portal locks. Without
 * SSE the client polls every 15 s.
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
        if (p.conversationId !== c.id) return;
        if (p.read) send("read", {});
        else send("message", { id: p.id });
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
        void streamAccess(ctx, c.id).then(
          (state) => {
            if (state !== "open") {
              if (state === "locked") send("locked", { projectId: c.projectId });
              else send("closed", {});
              return close();
            }
            send("ping", { t: Date.now() });
            void markSeen(ctx, c.id).catch(() => undefined);
          },
          () => close(),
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
