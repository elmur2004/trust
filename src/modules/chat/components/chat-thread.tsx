"use client";
/**
 * One conversation, live: Server-Sent Events announce new/edited messages and reads; when the stream fails the
 * thread polls every 15 s. Both stop while the tab is hidden (the reader gets pushes) and it catches up on return. Older history loads with the button or by scrolling to the top. The server enforces every
 * rule; the buttons only follow it. Cards render from their whitelisted fields only.
 */
import { Bell, BellOff, Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useErrorText } from "@/lib/actions/use-action";
import type { Role } from "@/lib/auth/permissions";
import { cn } from "@/lib/utils";
import { Composer, type Outgoing } from "./composer";
import { LoadFailed } from "./load-failed";
import { MessageBubble, type Msg } from "./message-bubble";
import { CHAT_READ_EVENT } from "./use-unread";
import { followVisibility } from "./visibility";

interface Page {
  messages: Msg[];
  hasMore: boolean;
  members: { id: string; name: string; role: string }[];
  reads: { name: string | null; at: string }[];
  muted: boolean;
  me: { canModerate: boolean; editWindowMs: number; name: string };
  now: string;
}
type Meta = Pick<Page, "members" | "reads" | "muted" | "me">;

type Failure = { ok: false; status: number; code: string; details?: unknown; messageAr: string };

async function call<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | Failure> {
  try {
    const res = await fetch(url, init);
    const body = (await res.json().catch(() => null)) as
      ({ ok: boolean; data?: T } & Partial<Pick<Failure, "code" | "details" | "messageAr">>) | null;
    if (res.ok && body?.ok) return { ok: true, data: body.data as T };
    return {
      ok: false,
      status: res.status,
      code: body?.code ?? `HTTP_${res.status}`,
      details: body?.details,
      messageAr: body?.messageAr ?? "",
    };
  } catch {
    return { ok: false, status: 0, code: "OFFLINE", messageAr: "" };
  }
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

/** As many messages as one request returns. */
const PAGE = 60;

export function ChatThread({
  conversationId,
  projectId,
  role,
  canAttach = false,
  className,
}: {
  conversationId: string;
  projectId: string;
  /** The reader's role: which app a card opens in. */
  role: Role;
  canAttach?: boolean;
  className?: string;
}) {
  const t = useTranslations("chat");
  const errorText = useErrorText();
  const router = useRouter();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [mode, setMode] = useState<"live" | "polling">("live");
  const [locked, setLocked] = useState(false);
  const [now, setNow] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const loaded = useRef(false);
  const list = useRef<HTMLOListElement>(null);
  const known = useRef(new Set<string>());
  const last = useRef<{ id: string; at: string } | null>(null);
  const skew = useRef(0);
  /** The start of what is on screen: history before it is loaded only by asking. */
  const oldest = useRef("");
  const unreadPending = useRef(false);

  const merge = useCallback((incoming: Msg[], stick = true) => {
    if (!incoming.length) return;
    const newest = incoming.at(-1)!;
    const moved = !last.current || newest.createdAt > last.current.at;
    if (moved) last.current = { id: newest.id, at: newest.createdAt };
    for (const m of incoming) {
      known.current.add(m.id);
      if (!oldest.current || m.createdAt < oldest.current) oldest.current = m.createdAt;
    }
    setMsgs((prev) => {
      const byId = new Map(prev.map((m) => [m.id, m]));
      for (const m of incoming) byId.set(m.id, m);
      return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    });
    if (moved && stick) requestAnimationFrame(() => list.current?.scrollTo({ top: list.current.scrollHeight }));
  }, []);

  const fail = useCallback(
    (r: Failure) => {
      if (r.status === 423) {
        setLocked(true);
        router.refresh();
        return false;
      }
      toast.error(r.code === "OFFLINE" ? t("offline") : errorText(r));
      return false;
    },
    [errorText, router, t],
  );

  /** "Read up to now", only while the chat is really on screen (that is what "شافها" means). */
  const markRead = useCallback(async () => {
    if (document.visibilityState !== "visible") {
      unreadPending.current = true;
      return;
    }
    unreadPending.current = false;
    const r = await call(`/api/chat/${conversationId}/read`, { method: "POST" });
    if (r.ok) window.dispatchEvent(new Event(CHAT_READ_EVENT));
  }, [conversationId]);

  const fetchPage = useCallback(
    async (query: string) => {
      const r = await call<Page>(`/api/chat/${conversationId}/messages${query}`);
      if (!r.ok) {
        setLoadError(true);
        fail(r);
        return null;
      }
      loaded.current = true;
      setLoadError(false);
      const { members, reads, muted, me } = r.data;
      skew.current = Date.parse(r.data.now) - Date.now();
      setNow(Date.parse(r.data.now));
      setMeta({ members, reads, muted, me });
      return r.data;
    },
    [conversationId, fail],
  );

  /** The last page again: the first load, and each poll (it also brings edits, deletes and reads). */
  const loadLatest = useCallback(async () => {
    const first = !last.current;
    const page = await fetchPage("");
    if (!page) return;
    if (first) setHasMore(page.hasMore);
    const fresh = page.messages.some((m) => !m.mine && !known.current.has(m.id));
    merge(page.messages);
    if (first || fresh) void markRead();
  }, [fetchPage, markRead, merge]);

  const loadNew = useCallback(async () => {
    if (!last.current) return loadLatest();
    const page = await fetchPage(`?after=${last.current.id}`);
    if (!page?.messages.length) return;
    merge(page.messages);
    if (page.messages.some((m) => !m.mine)) void markRead();
  }, [fetchPage, loadLatest, markRead, merge]);

  /** One message by id: a new one, or an edit or delete (which keeps its id, so "after" would miss it). */
  const loadOne = useCallback(
    async (id: string) => {
      if (!last.current) return loadLatest();
      const isNew = !known.current.has(id);
      const page = await fetchPage(`?only=${id}`);
      const m = page?.messages[0];
      // a change to history that was never loaded would leave a gap above it
      if (!m || (isNew && m.createdAt < oldest.current)) return;
      merge([m]);
      if (isNew && !m.mine) void markRead();
    },
    [fetchPage, loadLatest, markRead, merge],
  );

  const loadOlder = async () => {
    const el = list.current;
    if (!el || loadingOlder || !hasMore || !msgs[0]) return;
    setLoadingOlder(true);
    const page = await fetchPage(`?before=${msgs[0].id}`);
    if (page) {
      const fromEnd = el.scrollHeight - el.scrollTop;
      // the reader stays on the same message while the older ones appear above it
      flushSync(() => {
        setHasMore(page.hasMore);
        merge(page.messages, false);
      });
      el.scrollTop = el.scrollHeight - fromEnd;
    }
    setLoadingOlder(false);
  };

  /** Back to a tab that was hidden: everything after the last message seen, then the edits of the latest page. */
  const catchUp = useCallback(async () => {
    for (let k = 0; k < 20 && last.current; k++) {
      const page = await fetchPage(`?after=${last.current.id}`);
      if (!page) return;
      merge(page.messages);
      if (page.messages.length < PAGE) break;
    }
    await loadLatest();
    void markRead();
  }, [fetchPage, loadLatest, markRead, merge]);

  useEffect(() => {
    let es: EventSource | null = null;
    let poll: number | null = null;
    let live = true;
    let shut = false;
    void Promise.resolve().then(loadLatest);
    const stop = () => {
      es?.close();
      es = null;
      if (poll !== null) window.clearInterval(poll);
      poll = null;
    };
    const startPolling = () => {
      setMode("polling");
      if (poll === null) poll = window.setInterval(() => live && void loadLatest(), 15_000);
    };
    const connect = () => {
      if (shut) return;
      if (typeof EventSource === "undefined") return startPolling();
      es = new EventSource(`/api/chat/stream?conversationId=${conversationId}`);
      es.addEventListener("ready", () => {
        setMode("live");
        // the stream is up but the first load failed: load now
        if (!loaded.current) void loadLatest();
      });
      es.addEventListener("message", (e) => void loadOne((JSON.parse((e as MessageEvent).data) as { id: string }).id));
      es.addEventListener("read", () => void fetchPage(`?after=${last.current?.id ?? ""}`));
      es.addEventListener("locked", () => {
        shut = true;
        setLocked(true);
        stop();
        router.refresh();
      });
      es.addEventListener("closed", () => {
        // no longer allowed here: stop asking; the refreshed page says where the reader belongs now
        shut = true;
        stop();
        router.refresh();
      });
      es.onerror = () => {
        es?.close();
        startPolling();
      };
    };
    const unfollow = followVisibility(document, {
      open: (returned) => {
        connect();
        if (returned) void catchUp();
      },
      close: stop,
    });
    const onVisible = () => {
      if (unreadPending.current) void markRead();
    };
    document.addEventListener("visibilitychange", onVisible);
    // the edit and delete buttons leave when their window passes
    const clock = window.setInterval(() => setNow(Date.now() + skew.current), 15_000);
    return () => {
      live = false;
      unfollow();
      stop();
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(clock);
    };
  }, [conversationId, fetchPage, loadLatest, loadOne, markRead, catchUp, router]);

  const send = async (m: Outgoing) => {
    const r = await call<{ messageId: string }>(`/api/chat/${conversationId}/messages`, json("POST", m));
    if (!r.ok) return fail(r);
    await loadNew();
    return true;
  };
  const edit = async (id: string, body: string) => {
    const r = await call(`/api/chat/messages/${id}`, json("PATCH", { body }));
    if (!r.ok) return fail(r);
    await loadOne(id);
    return true;
  };
  const remove = async (id: string, reason: string | null) => {
    const r = await call(`/api/chat/messages/${id}`, json("DELETE", { reason }));
    if (!r.ok) return fail(r);
    await loadOne(id);
    list.current?.focus();
    return true;
  };
  const toggleMute = async () => {
    if (!meta) return;
    const muted = !meta.muted;
    const r = await call(`/api/chat/${conversationId}/mute`, json("POST", { muted }));
    if (!r.ok) return void fail(r);
    setMeta((x) => (x ? { ...x, muted } : x));
    toast.success(muted ? t("mutedDone") : t("unmutedDone"));
  };

  if (locked)
    return (
      <div className="flex items-center gap-2 rounded-2xl bg-ink-100 p-4 text-ink-700">
        <Lock aria-hidden className="size-4" />
        {t("locked")}
      </div>
    );

  // the members list leaves the reader out, and a mention of the reader is highlighted too
  const names = meta ? [...meta.members.map((p) => p.name), meta.me.name] : [];
  const seenBy = (m: Msg) => {
    if (!meta || !m.mine || m.card || m.deleted) return null;
    const who = meta.reads.filter((r) => r.at >= m.createdAt);
    return who.length ? who.flatMap((r) => (r.name ? [r.name] : [])) : null;
  };

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-xs text-ink-500" role="status">
          {mode === "live" ? t("live") : t("polling")}
        </p>
        {meta ? (
          <Button variant="ghost" size="sm" className="min-h-11" aria-pressed={meta.muted} onClick={toggleMute}>
            {meta.muted ? <BellOff aria-hidden /> : <Bell aria-hidden />}
            {meta.muted ? t("unmute") : t("mute")}
          </Button>
        ) : null}
      </div>
      <ol
        ref={list}
        tabIndex={0} // the arrow keys scroll the conversation even when no message has a link
        aria-label={t("messages")}
        className="min-h-48 flex-1 space-y-3 overflow-y-auto rounded-panel pe-1 focus-visible:outline-2 focus-visible:outline-gold-500"
        aria-live="polite"
        onScroll={(e) => {
          if (e.currentTarget.scrollTop < 40) void loadOlder();
        }}
      >
        {hasMore ? (
          <li className="flex justify-center">
            <Button variant="secondary" className="min-h-11" loading={loadingOlder} onClick={loadOlder}>
              {t("loadOlder")}
            </Button>
          </li>
        ) : null}
        {msgs.length === 0 ? (
          !meta && loadError ? (
            <LoadFailed onRetry={() => void loadLatest()} />
          ) : (
            <li className="text-sm text-ink-500">{meta ? t("empty") : t("loading")}</li>
          )
        ) : null}
        {msgs.map((m) => (
          <MessageBubble
            key={m.id}
            m={m}
            role={role}
            projectId={projectId}
            names={names}
            seenBy={seenBy(m)}
            now={now}
            windowMs={meta?.me.editWindowMs ?? 0}
            moderator={meta?.me.canModerate ?? false}
            onEdit={edit}
            onDelete={remove}
          />
        ))}
      </ol>
      <Composer projectId={projectId} canAttach={canAttach} members={meta?.members ?? []} onSend={send} />
    </div>
  );
}
