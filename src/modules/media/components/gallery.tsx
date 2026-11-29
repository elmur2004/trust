"use client";
/**
 * Project gallery (docs/modules/10 "Approval for client"): selection mode, "نشر للعميل" with a caption, remove from
 * the client, hide, and a ZIP of the selection. Thumbnails and files only through /api/media/:id.
 */
import { Check, Download, EyeOff, Eye, Send, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { hideAction, publishAction, unhideAction, unpublishAction } from "../actions";

export interface GalleryPhoto {
  id: string;
  takenAt: string | null;
  visibility: "INTERNAL" | "PENDING_CLIENT" | "CLIENT_APPROVED" | "HIDDEN";
  task: string | null;
}

const TONE = { INTERNAL: "neutral", PENDING_CLIENT: "gold", CLIENT_APPROVED: "success", HIDDEN: "neutral" } as const;
const FILTERS = ["all", "PENDING_CLIENT", "CLIENT_APPROVED", "INTERNAL", "HIDDEN"] as const;

export function Gallery({
  projectId,
  photos,
  filter,
  canPublish,
}: {
  projectId: string;
  photos: GalleryPhoto[];
  filter: (typeof FILTERS)[number];
  canPublish: boolean;
}) {
  const t = useTranslations("gallery");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const fmt = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", {
    dateStyle: "medium",
    timeZone: "Africa/Cairo",
  });
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [publishing, setPublishing] = useState(false);
  const { run, pending } = useActionRunner();
  const toggle = (id: string) => setPicked((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));
  const each = (fn: typeof hideAction) =>
    run(
      async () => {
        for (const mediaId of picked) {
          const r = await fn({ mediaId, projectId });
          if (!r.ok) return r;
        }
        return { ok: true as const, data: null };
      },
      () => (toast.success(t("done")), setPicked([]), router.refresh()),
    );
  const zipHref = `/api/media/zip?projectId=${projectId}${picked.length ? `&ids=${picked.join(",")}` : ""}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav aria-label={t("title")} className="flex flex-wrap gap-2 text-sm">
          {FILTERS.map((f) => (
            <Link
              key={f}
              href={f === "all" ? `/projects/${projectId}/photos` : `/projects/${projectId}/photos?v=${f}`}
              aria-current={filter === f ? "page" : undefined}
              className="flex min-h-11 items-center rounded-full border border-ink-200 px-4 aria-[current=page]:border-ink-950 aria-[current=page]:bg-ink-950 aria-[current=page]:text-cream"
            >
              {t(`filters.${f}`)}
            </Link>
          ))}
        </nav>
        <div className="flex flex-wrap gap-2">
          {selecting ? (
            <>
              <span className="self-center text-sm text-ink-700" role="status">
                {t("selected", { n: picked.length })}
              </span>
              {canPublish ? (
                <>
                  <Button size="sm" disabled={!picked.length} onClick={() => setPublishing(true)}>
                    <Send aria-hidden className="rtl:-scale-x-100" />
                    {t("publish")}
                  </Button>
                  {filter === "CLIENT_APPROVED" ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!picked.length || pending}
                      onClick={() => each(unpublishAction)}
                    >
                      <Undo2 aria-hidden className="rtl:-scale-x-100" />
                      {t("unpublish")}
                    </Button>
                  ) : null}
                  {filter === "HIDDEN" ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!picked.length || pending}
                      onClick={() => each(unhideAction)}
                    >
                      <Eye aria-hidden />
                      {t("unhide")}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!picked.length || pending}
                      onClick={() => each(hideAction)}
                    >
                      <EyeOff aria-hidden />
                      {t("hide")}
                    </Button>
                  )}
                </>
              ) : null}
              {picked.length ? (
                <Button asChild size="sm" variant="secondary">
                  <a href={zipHref}>
                    <Download aria-hidden />
                    {t("download", { n: picked.length })}
                  </a>
                </Button>
              ) : (
                <Button size="sm" variant="secondary" disabled>
                  <Download aria-hidden />
                  {t("download", { n: 0 })}
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => (setSelecting(false), setPicked([]))}>
                {t("cancelSelect")}
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="secondary" onClick={() => setSelecting(true)}>
                <Check aria-hidden />
                {t("select")}
              </Button>
              {photos.length ? (
                <Button asChild size="sm" variant="ghost">
                  <a href={zipHref}>
                    <Download aria-hidden />
                    {t("downloadAll")}
                  </a>
                </Button>
              ) : null}
            </>
          )}
        </div>
      </div>

      {photos.length === 0 ? (
        <p className="p-6 text-center text-sm text-ink-500">{t("empty")}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {photos.map((p, k) => {
            const on = picked.includes(p.id);
            const date = p.takenAt ? fmt.format(new Date(p.takenAt)) : "";
            return (
              <li key={p.id} className="relative">
                {selecting ? (
                  <button
                    type="button"
                    aria-pressed={on}
                    aria-label={t("toggle", { n: k + 1 })}
                    onClick={() => toggle(p.id)}
                    className="group block w-full overflow-hidden rounded-2xl outline-offset-2 focus-visible:outline-2 focus-visible:outline-gold-500"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
                    <img
                      src={`/api/media/${p.id}?thumb=1`}
                      alt={t("photoAlt", { date })}
                      loading="lazy"
                      className={`aspect-square w-full object-cover transition ${on ? "opacity-70" : ""}`}
                    />
                    <span
                      aria-hidden
                      className={`absolute end-2 top-2 grid size-7 place-items-center rounded-full border-2 ${on ? "border-gold-500 bg-gold-500 text-ink-950" : "border-cream bg-ink-950/40"}`}
                    >
                      {on ? <Check className="size-4" /> : null}
                    </span>
                  </button>
                ) : (
                  <a
                    href={`/api/media/${p.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="block overflow-hidden rounded-2xl"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
                    <img
                      src={`/api/media/${p.id}?thumb=1`}
                      alt={t("photoAlt", { date })}
                      loading="lazy"
                      className="aspect-square w-full object-cover"
                    />
                  </a>
                )}
                <div className="mt-1 flex items-center justify-between gap-1">
                  <span className="truncate text-xs text-ink-500">{p.task ? t("task", { title: p.task }) : date}</span>
                  {p.visibility !== "INTERNAL" ? (
                    <StatusChip tone={TONE[p.visibility]}>{t(`visibility.${p.visibility}`)}</StatusChip>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {publishing ? (
        <PublishDialog
          projectId={projectId}
          ids={picked}
          onClose={() => setPublishing(false)}
          onDone={() => (setPublishing(false), setPicked([]), setSelecting(false), router.refresh())}
          closeLabel={tc("close")}
        />
      ) : null}
    </div>
  );
}

function PublishDialog({
  projectId,
  ids,
  onClose,
  onDone,
  closeLabel,
}: {
  projectId: string;
  ids: string[];
  onClose: () => void;
  onDone: () => void;
  closeLabel: string;
}) {
  const t = useTranslations("gallery");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [caption, setCaption] = useState("");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={closeLabel}>
        <DialogTitle>{t("publishTitle", { n: ids.length })}</DialogTitle>
        <DialogDescription>{t("publishHint")}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => publishAction({ projectId, mediaIds: ids, caption: caption || null }),
              (r) => (toast.success(t("published", { n: r.published })), onDone()),
              { inline: true },
            );
          }}
        >
          <Field id="pb-caption" label={t("caption")}>
            <Textarea
              id="pb-caption"
              rows={2}
              maxLength={300}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
            />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              <Send aria-hidden className="rtl:-scale-x-100" />
              {t("publish")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
