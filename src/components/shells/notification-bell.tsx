"use client";
/** The bell: unread count, a drawer with the latest rows, mark read; polls every 60 s and on focus. */
import { Bell, CheckCheck } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { DateText } from "@/components/trust/date-text";
import { Button } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";

type Item = { id: string; title: string; body: string | null; url: string | null; read: boolean; at: string };
type Status = "loading" | "ok" | "error" | "locked";

export function NotificationBell({ settingsHref }: { settingsHref: string }) {
  const t = useTranslations("notifications");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status>("loading");
  const [data, setData] = useState<{ unread: number; items: Item[] }>({ unread: 0, items: [] });
  const [announce, setAnnounce] = useState("");
  const lastUnread = useRef(0);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications");
      // a client whose portal is locked sees only what is due: that is an answer, not a failure
      if (res.status === 423) {
        setData({ unread: 0, items: [] });
        lastUnread.current = 0;
        return setStatus("locked");
      }
      const r = res.ok ? await res.json() : null;
      if (!r?.ok) throw new Error("notifications failed");
      setData(r.data);
      setStatus("ok");
      // say it only when something new arrived, not on every poll
      if (r.data.unread > lastUnread.current) setAnnounce(t("bellUnread", { n: r.data.unread }));
      lastUnread.current = r.data.unread;
    } catch {
      setStatus((s) => (s === "ok" ? "ok" : "error")); // keep the last good list on a failed poll
    }
  }, [t]);
  useEffect(() => {
    // first load right after mount, then every 60 s and whenever the window regains focus
    const first = window.setTimeout(() => void load(), 0);
    const id = window.setInterval(() => void load(), 60_000);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);
  const mark = async (body: object) => {
    await fetch("/api/notifications", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    void load();
  };
  return (
    <>
      <button
        type="button"
        onClick={() => (setOpen(true), void load())}
        className="relative grid size-11 place-items-center rounded-full text-ink-700 hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500"
        aria-label={data.unread ? t("bellUnread", { n: data.unread }) : t("bell")}
        aria-haspopup="dialog"
      >
        <Bell className="size-5" aria-hidden />
        {data.unread ? (
          <span
            className="absolute end-0.5 top-0.5 grid min-w-5 place-items-center rounded-full bg-danger-600 px-1 text-xs text-white tabular"
            aria-hidden
          >
            {data.unread > 99 ? "99+" : data.unread}
          </span>
        ) : null}
      </button>
      <span className="sr-only" aria-live="polite">
        {announce}
      </span>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent closeLabel={tc("close")}>
          <SheetHeader>
            <SheetTitle>{t("title")}</SheetTitle>
            <SheetDescription>
              {status === "locked" ? t("locked") : data.unread ? t("unread", { n: data.unread }) : t("allRead")}
            </SheetDescription>
          </SheetHeader>
          <SheetBody className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {data.unread ? (
                <Button size="sm" variant="secondary" className="min-h-11" onClick={() => void mark({ all: true })}>
                  <CheckCheck aria-hidden />
                  {t("markAll")}
                </Button>
              ) : null}
              <Link
                href={settingsHref}
                onClick={() => setOpen(false)}
                className="inline-flex min-h-11 items-center rounded-control px-3 text-sm text-ink-700 hover:bg-ink-100"
              >
                {t("settings")}
              </Link>
            </div>
            {status === "loading" ? (
              <div className="space-y-2" aria-hidden>
                {[0, 1, 2].map((k) => (
                  <Skeleton key={k} className="h-14 w-full" />
                ))}
              </div>
            ) : null}
            {status === "error" ? (
              <div className="flex flex-wrap items-center gap-3" role="alert">
                <p className="text-sm text-danger-600">{t("loadError")}</p>
                <Button size="sm" variant="secondary" className="min-h-11" onClick={() => void load()}>
                  {tc("retry")}
                </Button>
              </div>
            ) : null}
            {status === "ok" && data.items.length === 0 ? <p className="text-sm text-ink-500">{t("empty")}</p> : null}
            <ul className="divide-y divide-ink-100">
              {data.items.map((n) => {
                const inner = (
                  <>
                    <span className="flex items-start gap-2">
                      {n.read ? null : (
                        <>
                          <span className="mt-2 size-2 shrink-0 rounded-full bg-gold-500" aria-hidden />
                          <span className="sr-only">{t("new")}</span>
                        </>
                      )}
                      <span className={`block ${n.read ? "text-ink-700" : "font-medium text-ink-900"}`}>{n.title}</span>
                    </span>
                    {n.body ? <span className="block text-sm text-ink-500">{n.body}</span> : null}
                    <DateText value={n.at} time className="block text-xs text-ink-500" />
                  </>
                );
                return (
                  <li key={n.id} className="py-2">
                    {n.url ? (
                      <Link
                        href={n.url}
                        className="block min-h-11 rounded-2xl px-2 py-1 hover:bg-ink-100"
                        onClick={() => (setOpen(false), n.read ? null : void mark({ ids: [n.id] }))}
                      >
                        {inner}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        className="block min-h-11 w-full rounded-2xl px-2 py-1 text-start hover:bg-ink-100"
                        onClick={() => void mark({ ids: [n.id] })}
                      >
                        {inner}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </SheetBody>
        </SheetContent>
      </Sheet>
    </>
  );
}
