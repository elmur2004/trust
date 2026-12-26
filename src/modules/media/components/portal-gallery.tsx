"use client";
/**
 * The client's photos (docs/modules/10): by date or by section (بند), a viewer with next/previous, a selection to
 * download. Files only through /api/media/:id, which serves the watermarked copy.
 */
import { Check, ChevronLeft, ChevronRight, Download } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { dmy } from "@/lib/time";
import { GALLERY_PAGE, zipLinks } from "../links";
import { DownloadLinks } from "./download-links";

export interface PortalGalleryPhoto {
  id: string;
  takenOn: string | null;
  caption: string | null;
  section: string | null;
}

/** `?s=` of the photos that belong to no section (the page reads the same mark). */
const NO_SECTION = "-";

const chip =
  "flex min-h-11 items-center rounded-full border border-ink-200 px-4 text-sm aria-[current=page]:border-ink-950 aria-[current=page]:bg-ink-950 aria-[current=page]:text-cream";

export function PortalGallery({
  projectId,
  photos,
  total,
  allTotal,
  zipMax,
  take,
  view,
  sections,
  section,
}: {
  projectId: string;
  photos: PortalGalleryPhoto[];
  /** Photos in this view; more than shown means "show older". */
  total: number;
  allTotal: number;
  zipMax: number;
  take: number;
  view: "date" | "section";
  sections: { title: string | null; count: number }[];
  section: string | null;
}) {
  const t = useTranslations("portalGallery");
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const base = `/portal/${projectId}/gallery`;
  const href = (q: Record<string, string>) => (Object.keys(q).length ? `${base}?${new URLSearchParams(q)}` : base);
  const current: Record<string, string> = view === "section" ? { by: "section", s: section ?? NO_SECTION } : {};
  const toggle = (id: string) => setPicked((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));

  const groups =
    view === "section"
      ? [{ key: "section", day: null, items: photos }]
      : [...new Set(photos.map((p) => p.takenOn ?? ""))].map((d) => ({
          key: d,
          day: d,
          items: photos.filter((p) => (p.takenOn ?? "") === d),
        }));
  const alt = (p: PortalGalleryPhoto) => t("photoAlt", { date: p.takenOn ? dmy(p.takenOn) : "" });

  if (!allTotal)
    return (
      <div className="rounded-card bg-surface">
        <EmptyState title={t("empty")} />
      </div>
    );

  return (
    <div className="space-y-4">
      <nav aria-label={t("viewLabel")} className="flex flex-wrap gap-2">
        <Link href={base} scroll={false} aria-current={view === "date" ? "page" : undefined} className={chip}>
          {t("byDate")}
        </Link>
        <Link
          href={href({ by: "section" })}
          scroll={false}
          aria-current={view === "section" ? "page" : undefined}
          className={chip}
        >
          {t("bySection")}
        </Link>
      </nav>
      {view === "section" ? (
        <nav aria-label={t("bySection")} className="flex flex-wrap gap-2">
          {sections.map((s) => (
            <Link
              key={s.title ?? NO_SECTION}
              href={href({ by: "section", s: s.title ?? NO_SECTION })}
              scroll={false}
              aria-current={s.title === section ? "page" : undefined}
              className={chip}
            >
              {t("sectionCount", { name: s.title ?? t("noSection"), n: s.count })}
            </Link>
          ))}
        </nav>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {selecting ? (
          <>
            <span role="status" className="text-sm text-ink-700">
              {t("selected", { n: picked.length })}
            </span>
            {picked.length ? (
              <DownloadLinks
                links={zipLinks(projectId, { ids: picked, max: zipMax })}
                label={t("downloadSelected", { n: picked.length })}
              />
            ) : (
              <Button variant="secondary" className="min-h-11" disabled>
                <Download aria-hidden />
                {t("downloadSelected", { n: 0 })}
              </Button>
            )}
            <Button variant="ghost" className="min-h-11" onClick={() => (setSelecting(false), setPicked([]))}>
              {t("cancelSelect")}
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" className="min-h-11" onClick={() => setSelecting(true)}>
              <Check aria-hidden />
              {t("select")}
            </Button>
            <DownloadLinks links={zipLinks(projectId, { total: allTotal, max: zipMax })} label={t("download")} />
          </>
        )}
      </div>

      {groups.map((g) => (
        <section key={g.key} aria-label={g.day ? dmy(g.day) : t("title")} className="space-y-2">
          {g.day ? (
            <h2 className="text-sm font-medium text-ink-700">
              <DateText value={g.day} />
            </h2>
          ) : null}
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {g.items.map((m) => {
              const on = picked.includes(m.id);
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    aria-pressed={selecting ? on : undefined}
                    onClick={() => (selecting ? toggle(m.id) : setOpen(photos.indexOf(m)))}
                    className="relative block w-full overflow-hidden rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-500"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
                    <img
                      src={`/api/media/${m.id}?thumb=1`}
                      alt={alt(m)}
                      loading="lazy"
                      className={`aspect-square w-full object-cover ${on ? "opacity-70" : ""}`}
                    />
                    {selecting ? (
                      <span
                        aria-hidden
                        className={`absolute end-2 top-2 grid size-7 place-items-center rounded-full border-2 ${on ? "border-gold-500 bg-gold-500 text-ink-950" : "border-cream bg-ink-950/40"}`}
                      >
                        {on ? <Check className="size-4" /> : null}
                      </span>
                    ) : null}
                  </button>
                  {m.caption ? <p className="mt-1 text-xs text-ink-700">{m.caption}</p> : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {total > photos.length ? (
        <div className="flex flex-col items-center gap-1">
          <p className="text-sm text-ink-500">{t("shown", { n: photos.length, total })}</p>
          <Button asChild variant="secondary" className="min-h-11">
            <Link href={href({ ...current, n: String(take + GALLERY_PAGE) })} scroll={false}>
              {t("older")}
            </Link>
          </Button>
        </div>
      ) : null}

      {open !== null && photos[open] ? (
        <Viewer photos={photos} index={open} alt={alt(photos[open])} onIndex={setOpen} onClose={() => setOpen(null)} />
      ) : null}
    </div>
  );
}

function Viewer({
  photos,
  index,
  alt,
  onIndex,
  onClose,
}: {
  photos: PortalGalleryPhoto[];
  index: number;
  alt: string;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const t = useTranslations("portalGallery");
  const tc = useTranslations("common");
  const rtl = useLocale() === "ar";
  const touch = useRef<number | null>(null);
  const p = photos[index]!;
  const go = (step: number) => {
    const next = index + step;
    if (next >= 0 && next < photos.length) onIndex(next);
  };
  // "next" lies where the eye goes: to the left in Arabic, to the right in English
  const forward = rtl ? -1 : 1;
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent
        closeLabel={tc("close")}
        className="space-y-3 p-4 sm:max-w-3xl"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") go(forward);
          if (e.key === "ArrowLeft") go(-forward);
        }}
      >
        <DialogTitle className="text-base">{t("photoOf", { n: index + 1, total: photos.length })}</DialogTitle>
        <DialogDescription>
          {[p.takenOn ? dmy(p.takenOn) : "", p.section, p.caption].filter(Boolean).join(" · ")}
        </DialogDescription>
        {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
        <img
          key={p.id}
          src={`/api/media/${p.id}`}
          alt={alt}
          onTouchStart={(e) => (touch.current = e.touches[0]?.clientX ?? null)}
          onTouchEnd={(e) => {
            const dx = (e.changedTouches[0]?.clientX ?? 0) - (touch.current ?? 0);
            if (touch.current !== null && Math.abs(dx) > 50) go(-Math.sign(dx) * forward);
            touch.current = null;
          }}
          className="mx-auto max-h-[60dvh] w-full rounded-2xl object-contain"
        />
        <div className="flex items-center justify-between gap-2">
          <Button variant="secondary" className="min-h-11" disabled={index === 0} onClick={() => go(-1)}>
            <ChevronRight aria-hidden className="ltr:-scale-x-100" />
            {t("previous")}
          </Button>
          <Button asChild variant="ghost" className="min-h-11">
            <a href={`/api/media/${p.id}`} download={`TRUST-${p.takenOn ?? "photo"}-${index + 1}.webp`}>
              <Download aria-hidden />
              {t("downloadOne")}
            </a>
          </Button>
          <Button variant="secondary" className="min-h-11" disabled={index === photos.length - 1} onClick={() => go(1)}>
            {t("next")}
            <ChevronLeft aria-hidden className="ltr:-scale-x-100" />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
