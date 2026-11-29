"use client";
/**
 * Ctrl+K (⌘K): search clients, projects, estimates and items the user may see. The shortcut uses the key's code
 * (KeyK), so it works on an Arabic keyboard layout too. Arrow keys move, Enter opens, Escape closes. Phones get an
 * icon button (no keyboard shortcut there).
 */
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

type Hit = { kind: string; id: string; title: string; sub: string | null; href: string };
type Status = "idle" | "loading" | "ok" | "error";

const noop = () => () => undefined;
const isApple = () => /Mac|iPhone|iPad/.test(navigator.platform);

export function CommandPalette() {
  const t = useTranslations("search");
  const tc = useTranslations("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  const [active, setActive] = useState(0);
  const apple = useSyncExternalStore(noop, isApple, () => false);
  const query = q.trim();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyK") {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    const ctl = new AbortController();
    const id = window.setTimeout(async () => {
      if (query.length < 2) {
        setHits([]);
        setStatus("idle");
        return;
      }
      setStatus("loading");
      try {
        const r = await fetch(`/api/search?q=${encodeURIComponent(query)}`, { signal: ctl.signal });
        const body = r.ok ? await r.json() : null;
        if (!body?.ok) throw new Error("search failed");
        setHits(body.data);
        setActive(0);
        setStatus("ok");
      } catch {
        if (!ctl.signal.aborted) setStatus("error");
      }
    }, 200);
    // a slower answer for an older query never overwrites the newer one
    return () => (window.clearTimeout(id), ctl.abort());
  }, [query, open]);

  // keep the highlighted option visible while moving with the arrow keys
  useEffect(() => {
    const h = hits[active];
    if (h) document.getElementById(`cmdk-${h.kind}-${h.id}`)?.scrollIntoView({ block: "nearest" });
  }, [active, hits]);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setQ("");
      setHits([]);
      setStatus("idle");
    }
  };

  const go = (h: Hit) => {
    onOpenChange(false);
    router.push(h.href);
  };

  const announce =
    status === "loading"
      ? t("loading")
      : status === "error"
        ? t("error")
        : status === "ok"
          ? hits.length
            ? t("count", { n: hits.length })
            : t("empty")
          : "";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="grid size-11 place-items-center rounded-full text-ink-700 hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500 sm:hidden"
        aria-label={t("open")}
      >
        <Search className="size-5" aria-hidden />
      </button>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="relative hidden h-10 w-full max-w-md items-center gap-2 rounded-full border border-ink-200 bg-surface ps-3 pe-3 text-sm text-ink-500 hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500 sm:flex"
        aria-keyshortcuts="Control+K Meta+K"
      >
        <Search className="size-4 text-ink-400" aria-hidden />
        <span className="flex-1 text-start">{t("placeholder")}</span>
        <kbd dir="ltr" className="rounded border border-ink-200 px-1.5 text-xs text-ink-500">
          {apple ? "⌘K" : "Ctrl K"}
        </kbd>
      </button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent closeLabel={tc("close")}>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("hint")}</DialogDescription>
          <div className="mt-3 space-y-2">
            <label className="relative block">
              <span className="sr-only">{t("placeholder")}</span>
              <Search
                className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-400"
                aria-hidden
              />
              <input
                autoFocus
                type="search"
                role="combobox"
                aria-autocomplete="list"
                aria-haspopup="listbox"
                aria-expanded={hits.length > 0}
                aria-controls="cmdk-list"
                aria-activedescendant={hits[active] ? `cmdk-${hits[active]!.kind}-${hits[active]!.id}` : undefined}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (!hits.length) return;
                  if (e.key === "ArrowDown") (e.preventDefault(), setActive((a) => Math.min(a + 1, hits.length - 1)));
                  if (e.key === "ArrowUp") (e.preventDefault(), setActive((a) => Math.max(a - 1, 0)));
                  if (e.key === "Enter" && hits[active]) (e.preventDefault(), go(hits[active]!));
                }}
                placeholder={t("placeholder")}
                className="h-12 w-full rounded-full border border-ink-200 bg-surface ps-9 pe-4 placeholder:text-ink-500 focus-visible:outline-2 focus-visible:outline-gold-500"
              />
            </label>
            <p role="status" className="sr-only">
              {announce}
            </p>
            {status === "loading" && !hits.length ? <p className="px-2 text-sm text-ink-500">{t("loading")}</p> : null}
            {status === "error" ? <p className="px-2 text-sm text-danger-600">{t("error")}</p> : null}
            {status === "ok" && hits.length === 0 ? <p className="px-2 text-sm text-ink-500">{t("empty")}</p> : null}
            <ul id="cmdk-list" role="listbox" aria-label={t("title")} className="max-h-80 overflow-y-auto">
              {hits.map((h, k) => (
                <li
                  key={`${h.kind}-${h.id}`}
                  id={`cmdk-${h.kind}-${h.id}`}
                  role="option"
                  aria-selected={k === active}
                  className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl px-3 ${k === active ? "bg-ink-100" : ""}`}
                  onMouseEnter={() => setActive(k)}
                  onClick={() => go(h)}
                >
                  <span className="rounded-full bg-gold-50 px-2 py-0.5 text-xs text-gold-700">
                    {t(`kinds.${h.kind}`)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-ink-900">{h.title}</span>
                  {h.sub ? (
                    <bdi dir="ltr" className="text-xs text-ink-500">
                      {h.sub}
                    </bdi>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
