"use client";
/**
 * Project gallery (docs/modules/10 "Approval for client"): selection mode, "نشر للعميل" with a caption, remove from
 * the client, hide, and a ZIP of the selection. Thumbnails and files only through /api/media/:id.
 */
import { Check, Download, EyeOff, Eye, Send, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, NativeSelect, Textarea } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { dmy } from "@/lib/time";
import { hideAction, publishAction, unhideAction, unpublishAction } from "../actions";
import { GALLERY_PAGE, zipLinks } from "../links";
import { onScreen } from "../selection";
import { DownloadLinks } from "./download-links";

export interface GalleryPhoto {
  id: string;
  takenAt: string | null;
  visibility: "INTERNAL" | "PENDING_CLIENT" | "CLIENT_APPROVED" | "HIDDEN";
  task: string | null;
  /** Uploaded from a computer or a phone's files on the office side (not a camera shot, not a chat attachment). */
  office: boolean;
}

const TONE = { INTERNAL: "neutral", PENDING_CLIENT: "gold", CLIENT_APPROVED: "success", HIDDEN: "neutral" } as const;
const FILTERS = ["all", "PENDING_CLIENT", "CLIENT_APPROVED", "INTERNAL", "HIDDEN"] as const;

export function Gallery({
  projectId,
  photos,
  filter,
  canPublish,
  canDownload,
  total,
  allTotal,
  zipMax,
  take,
  sections,
}: {
  projectId: string;
  photos: GalleryPhoto[];
  filter: (typeof FILTERS)[number];
  canPublish: boolean;
  /** Without it (the accountant) the files are seen one by one and no ZIP is offered. */
  canDownload: boolean;
  /** Photos under this filter; more than shown means "show older". */
  total: number;
  /** All photos "download all" takes (hidden ones stay out). */
  allTotal: number;
  zipMax: number;
  take: number;
  sections: { id: string; title: string }[];
}) {
  const t = useTranslations("gallery");
  const tc = useTranslations("common");
  const router = useRouter();
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [publishing, setPublishing] = useState(false);
  const { run, pending } = useActionRunner();
  // the filter may hide photos picked before it: actions take, and count, only what is shown
  const selected = onScreen(
    picked,
    photos.map((p) => p.id),
  );
  const toggle = (id: string) => setPicked((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));
  const each = (fn: typeof hideAction) =>
    run(
      async () => {
        for (const mediaId of selected) {
          const r = await fn({ mediaId, projectId });
          if (!r.ok) return r;
        }
        return { ok: true as const, data: null };
      },
      () => (toast.success(t("done")), setPicked([]), router.refresh()),
    );
  const older = `/projects/${projectId}/photos?${new URLSearchParams({
    ...(filter === "all" ? {} : { v: filter }),
    n: String(take + GALLERY_PAGE),
  })}`;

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
                {t("selected", { n: selected.length })}
              </span>
              {canPublish ? (
                <>
                  <Button size="sm" disabled={!selected.length} onClick={() => setPublishing(true)}>
                    <Send aria-hidden className="rtl:-scale-x-100" />
                    {t("publish")}
                  </Button>
                  {filter === "CLIENT_APPROVED" ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!selected.length || pending}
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
                      disabled={!selected.length || pending}
                      onClick={() => each(unhideAction)}
                    >
                      <Eye aria-hidden />
                      {t("unhide")}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!selected.length || pending}
                      onClick={() => each(hideAction)}
                    >
                      <EyeOff aria-hidden />
                      {t("hide")}
                    </Button>
                  )}
                </>
              ) : null}
              {!canDownload ? null : selected.length ? (
                <DownloadLinks
                  links={zipLinks(projectId, { ids: selected, max: zipMax })}
                  label={t("download", { n: selected.length })}
                />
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
          ) : canPublish || canDownload ? (
            <>
              <Button size="sm" variant="secondary" onClick={() => setSelecting(true)}>
                <Check aria-hidden />
                {t("select")}
              </Button>
              {canDownload ? (
                <DownloadLinks
                  links={zipLinks(projectId, { total: allTotal, max: zipMax })}
                  label={t("downloadAll")}
                  variant="ghost"
                />
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      {photos.length === 0 ? (
        <p className="p-6 text-center text-sm text-ink-500">{t("empty")}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {photos.map((p, k) => {
            const on = picked.includes(p.id);
            const date = p.takenAt ? dmy(p.takenAt) : "";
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
                  <span className="truncate text-xs text-ink-500">
                    {p.task ? t("task", { title: p.task }) : p.office ? `${t("fromOffice")} · ${date}` : date}
                  </span>
                  {p.visibility !== "INTERNAL" ? (
                    <StatusChip tone={TONE[p.visibility]}>{t(`visibility.${p.visibility}`)}</StatusChip>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {total > photos.length ? (
        <div className="flex flex-col items-center gap-1">
          <p className="text-sm text-ink-500">{t("shown", { n: photos.length, total })}</p>
          <Button asChild variant="secondary" className="min-h-11">
            <Link href={older} scroll={false}>
              {t("older")}
            </Link>
          </Button>
        </div>
      ) : null}

      {publishing ? (
        <PublishDialog
          sections={sections}
          projectId={projectId}
          ids={selected}
          onClose={() => setPublishing(false)}
          onDone={() => (setPublishing(false), setPicked([]), setSelecting(false), router.refresh())}
          closeLabel={tc("close")}
        />
      ) : null}
    </div>
  );
}

function PublishDialog({
  sections,
  projectId,
  ids,
  onClose,
  onDone,
  closeLabel,
}: {
  sections: { id: string; title: string }[];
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
  const [section, setSection] = useState("");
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
              () =>
                publishAction({
                  projectId,
                  mediaIds: ids,
                  caption: caption || null,
                  estimateSectionId: section || null,
                }),
              (r) => (toast.success(t("published", { n: r.published })), onDone()),
              { inline: true },
            );
          }}
        >
          {sections.length ? (
            <Field id="pb-section" label={t("section")}>
              <NativeSelect id="pb-section" value={section} onChange={(e) => setSection(e.target.value)}>
                <option value="">{t("noSection")}</option>
                {sections.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.title}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}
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
