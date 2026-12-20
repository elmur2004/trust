"use client";
/**
 * One conversation, live: Server-Sent Events announce new/edited messages (then `?after=` fetches them); when the
 * stream fails the thread polls every 15 s. Own messages can be edited/deleted (the server enforces the window);
 * staff can attach site photos. Cards render from their whitelisted fields only.
 */
import { ImagePlus, Lock, Pencil, Send, Trash2, WifiOff, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { formatEGP } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { PortalCardDTO, PortalMessageDTO } from "@/modules/portal/dto.portal";

type Msg = PortalMessageDTO & { authorRole?: string | null };
type Page = { conversation: { id: string; kind: string }; messages: Msg[] };

const onlineStore = {
  subscribe: (cb: () => void) => {
    window.addEventListener("online", cb);
    window.addEventListener("offline", cb);
    return () => {
      window.removeEventListener("online", cb);
      window.removeEventListener("offline", cb);
    };
  },
  get: () => navigator.onLine,
  server: () => true,
};

async function call<T>(
  url: string,
  init?: RequestInit,
): Promise<{ ok: true; data: T } | { ok: false; status: number; code: string; messageAr?: string }> {
  try {
    const res = await fetch(url, init);
    const body = (await res.json().catch(() => null)) as {
      ok: boolean;
      data?: T;
      code?: string;
      messageAr?: string;
    } | null;
    if (res.ok && body?.ok) return { ok: true, data: body.data as T };
    return { ok: false, status: res.status, code: body?.code ?? `HTTP_${res.status}`, messageAr: body?.messageAr };
  } catch {
    return { ok: false, status: 0, code: "OFFLINE" };
  }
}

export function ChatThread({
  conversationId,
  projectId,
  canAttach = false,
  className,
}: {
  conversationId: string;
  projectId: string;
  canAttach?: boolean;
  className?: string;
}) {
  const t = useTranslations("chat");
  const te = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const time = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Africa/Cairo",
  });
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [mode, setMode] = useState<"live" | "polling">("live");
  const [locked, setLocked] = useState(false);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [pending, setPending] = useState<{ id: string; url: string }[]>([]);
  const last = useRef<string | null>(null);
  const end = useRef<HTMLLIElement>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const online = useSyncExternalStore(onlineStore.subscribe, onlineStore.get, onlineStore.server);

  const merge = useCallback((incoming: Msg[]) => {
    if (!incoming.length) return;
    setMsgs((prev) => {
      const byId = new Map(prev.map((m) => [m.id, m]));
      for (const m of incoming) byId.set(m.id, m);
      const out = [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      last.current = out.at(-1)?.id ?? null;
      return out;
    });
    requestAnimationFrame(() => end.current?.scrollIntoView({ block: "end" }));
  }, []);

  const fail = useCallback(
    (r: { status: number; code: string; messageAr?: string }) => {
      if (r.status === 423) {
        setLocked(true);
        router.refresh();
        return;
      }
      if (r.code === "OFFLINE") toast.error(t("offline"));
      else toast.error(te.has(r.code) ? te(r.code) : r.messageAr || te("INTERNAL"));
    },
    [router, t, te],
  );

  /** Everything after the newest message we have; a known id (an edit) reloads the last page. */
  const refresh = useCallback(
    async (knownId?: string) => {
      const url =
        knownId || !last.current
          ? `/api/chat/${conversationId}/messages`
          : `/api/chat/${conversationId}/messages?after=${last.current}`;
      const r = await call<Page>(url);
      if (r.ok) merge(r.data.messages);
      else fail(r);
      void fetch(`/api/chat/${conversationId}/read`, { method: "POST" }).catch(() => undefined);
    },
    [conversationId, fail, merge],
  );

  useEffect(() => {
    let es: EventSource | null = null;
    let poll: number | null = null;
    let live = true;
    void refresh();
    const startPolling = () => {
      setMode("polling");
      if (poll === null) poll = window.setInterval(() => live && void refresh(), 15_000);
    };
    if (typeof EventSource === "undefined") startPolling();
    else {
      es = new EventSource(`/api/chat/stream?conversationId=${conversationId}`);
      es.addEventListener("ready", () => setMode("live"));
      // a new or edited message: reload the latest page (an edit keeps its id, so "after" would miss it)
      es.addEventListener("message", (e) => {
        const id = (JSON.parse((e as MessageEvent).data) as { id: string }).id;
        void refresh(id);
      });
      es.addEventListener("locked", () => {
        setLocked(true);
        es?.close();
        router.refresh();
      });
      es.onerror = () => {
        es?.close();
        startPolling();
      };
    }
    return () => {
      live = false;
      es?.close();
      if (poll !== null) window.clearInterval(poll);
    };
  }, [conversationId, refresh, router]);

  const send = async () => {
    const text = body.trim();
    if (!text && pending.length === 0) return;
    setBusy(true);
    const r = await call<{ messageId: string }>(`/api/chat/${conversationId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        body: text || null,
        attachmentIds: pending.map((p) => p.id),
        clientMutationId: crypto.randomUUID(),
      }),
    });
    setBusy(false);
    if (!r.ok) return fail(r);
    setBody("");
    setPending([]);
    await refresh();
  };

  const attach = async (file: File) => {
    const form = new FormData();
    form.set("file", file);
    form.set("kind", "PHOTO");
    form.set("projectId", projectId);
    form.set("clientMutationId", crypto.randomUUID());
    const r = await call<{ mediaId: string }>("/api/media/upload", { method: "POST", body: form });
    if (!r.ok) return fail(r);
    setPending((xs) => [...xs, { id: r.data.mediaId, url: URL.createObjectURL(file) }]);
  };

  const saveEdit = async () => {
    if (!editing) return;
    const r = await call(`/api/chat/messages/${editing.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: editing.body }),
    });
    if (!r.ok) return fail(r);
    setEditing(null);
    await refresh(editing.id);
  };

  const remove = async (id: string) => {
    setConfirming(null);
    const r = await call(`/api/chat/messages/${id}`, { method: "DELETE" });
    if (!r.ok) return fail(r);
    await refresh(id);
  };

  // numbers and amounts are isolated so the currency and digits never flip inside Arabic text
  const ltr = (chunks: React.ReactNode) => <bdi dir="ltr">{chunks}</bdi>;
  const cardText = (c: PortalCardDTO) => {
    switch (c.type) {
      case "photos_published":
        return (
          <>
            {t.rich("cards.photos_published", { count: c.count, n: ltr })}
            {c.caption ? ` — ${c.caption}` : ""}
          </>
        );
      case "invoice_request":
        return t.rich("cards.invoice_request", {
          number: c.invoiceNumber ?? "",
          amount: c.amount ? formatEGP(c.amount) : "",
          n: ltr,
          m: ltr,
        });
      case "payment_received":
        return t.rich("cards.payment_received", { amount: c.amount ? formatEGP(c.amount) : "", m: ltr });
      case "change_order":
        return t.rich("cards.change_order", { code: c.code ?? "", n: ltr });
    }
  };

  if (locked)
    return (
      <div className="flex items-center gap-2 rounded-2xl bg-ink-100 p-4 text-ink-700">
        <Lock aria-hidden className="size-4" />
        {t("locked")}
      </div>
    );

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <p className="mb-2 text-xs text-ink-500" role="status">
        {mode === "live" ? t("live") : t("polling")}
      </p>
      <ol
        tabIndex={0} // the arrow keys scroll the conversation even when no message has a link
        aria-label={t("messages")}
        className="min-h-48 flex-1 space-y-3 overflow-y-auto rounded-panel pe-1 focus-visible:outline-2 focus-visible:outline-gold-500"
        aria-live="polite"
      >
        {msgs.length === 0 ? <li className="text-sm text-ink-500">{t("empty")}</li> : null}
        {msgs.map((m) => (
          <li key={m.id} className={cn("flex", m.mine ? "justify-start" : "justify-end")}>
            <div
              className={cn(
                "max-w-[85%] rounded-2xl px-3 py-2",
                m.card ? "bg-gold-50 text-ink-900" : m.mine ? "bg-ink-950 text-cream" : "bg-surface-2 text-ink-900",
              )}
            >
              <p className={cn("text-xs", m.mine && !m.card ? "text-gold-200" : "text-ink-500")}>
                {m.mine ? t("you") : (m.author ?? "")} · <bdi dir="ltr">{time.format(new Date(m.createdAt))}</bdi>
                {m.edited && !m.deleted ? ` · ${t("edited")}` : ""}
              </p>
              {m.deleted ? (
                <p className="text-sm italic opacity-70">{t("deleted")}</p>
              ) : editing?.id === m.id ? (
                <div className="mt-1 space-y-2">
                  <Textarea
                    aria-label={t("edit")}
                    rows={2}
                    value={editing.body}
                    onChange={(e) => setEditing({ id: m.id, body: e.target.value })}
                    className="text-ink-900"
                  />
                  <div className="flex gap-2">
                    <Button className="min-h-11" onClick={saveEdit}>
                      {t("save")}
                    </Button>
                    <Button className="min-h-11" variant="ghost" onClick={() => setEditing(null)}>
                      {t("cancel")}
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  {m.card ? <p className="font-medium">{cardText(m.card)}</p> : null}
                  {m.body && !m.card ? <p className="whitespace-pre-line">{m.body}</p> : null}
                  {m.attachments.length ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {m.attachments.map((a) => (
                        <a key={a} href={`/api/media/${a}`} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
                          <img
                            src={`/api/media/${a}?thumb=1`}
                            alt={t("attachment")}
                            className="size-24 rounded-xl object-cover"
                            loading="lazy"
                          />
                        </a>
                      ))}
                    </div>
                  ) : null}
                  {m.mine && !m.card ? (
                    confirming === m.id ? (
                      <div
                        className="mt-1 flex flex-wrap items-center gap-2"
                        role="group"
                        aria-label={t("confirmDelete")}
                      >
                        <span className="text-sm">{t("confirmDelete")}</span>
                        <Button size="sm" variant="danger" className="min-h-11" onClick={() => remove(m.id)}>
                          {t("delete")}
                        </Button>
                        <Button size="sm" variant="ghost" className="min-h-11" onClick={() => setConfirming(null)}>
                          {t("cancel")}
                        </Button>
                      </div>
                    ) : (
                      <div className="mt-1 flex gap-1">
                        <button
                          type="button"
                          className="grid size-11 place-items-center rounded-full opacity-70 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-gold-500"
                          aria-label={t("edit")}
                          onClick={() => setEditing({ id: m.id, body: m.body ?? "" })}
                        >
                          <Pencil aria-hidden className="size-4" />
                        </button>
                        <button
                          type="button"
                          className="grid size-11 place-items-center rounded-full opacity-70 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-gold-500"
                          aria-label={t("delete")}
                          onClick={() => setConfirming(m.id)}
                        >
                          <Trash2 aria-hidden className="size-4" />
                        </button>
                      </div>
                    )
                  ) : null}
                </>
              )}
            </div>
          </li>
        ))}
        <li ref={end} aria-hidden className="h-0" />
      </ol>
      {pending.length ? (
        <div className="mt-2 flex gap-2">
          {pending.map((p) => (
            <div key={p.id} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
              <img src={p.url} alt={t("attachment")} className="size-14 rounded-xl object-cover" />
              <button
                type="button"
                className="absolute -end-2 -top-2 grid size-11 place-items-center"
                aria-label={t("removeAttachment")}
                onClick={() => (URL.revokeObjectURL(p.url), setPending((xs) => xs.filter((x) => x.id !== p.id)))}
              >
                <span className="grid size-6 place-items-center rounded-full bg-ink-950 text-cream">
                  <X aria-hidden className="size-3.5" />
                </span>
              </button>
            </div>
          ))}
        </div>
      ) : null}
      {!online ? (
        <p className="mt-2 flex items-center gap-2 text-sm text-warning-700" role="status">
          <WifiOff aria-hidden className="size-4" />
          {t("offline")}
        </p>
      ) : null}
      <form
        className="mt-3 flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {canAttach ? (
          <label className="grid size-12 shrink-0 cursor-pointer place-items-center rounded-full border border-ink-200 focus-within:outline-2 focus-within:outline-gold-500 hover:bg-ink-100">
            <ImagePlus aria-hidden className="size-5" />
            <span className="sr-only">{t("attach")}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void attach(f);
                e.target.value = "";
              }}
            />
          </label>
        ) : null}
        <Textarea
          aria-label={t("placeholder")}
          placeholder={t("placeholder")}
          rows={1}
          maxLength={4000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends on a keyboard; on a phone it is a new line (the send button sends)
            if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(pointer: fine)").matches) {
              e.preventDefault();
              void send();
            }
          }}
          className="min-h-12 flex-1"
        />
        <Button type="submit" size="lg" className="h-12" loading={busy} disabled={!online} aria-label={t("send")}>
          <Send aria-hidden className="rtl:-scale-x-100" />
        </Button>
      </form>
    </div>
  );
}
