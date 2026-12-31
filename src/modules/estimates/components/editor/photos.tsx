"use client";
/**
 * The pictures of the client's document where they belong on the page: the cover beside the estimate's title, a
 * section's own under its heading. Both open one dialog that adds, captions and takes off.
 */
import { ImagePlus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { IMAGE_ACCEPT, sendForm, setImage } from "@/lib/upload";
import { cn } from "@/lib/utils";
import { removePhotoAction, setPhotoCaptionsAction } from "../../actions";
import type { EditorDto } from "../../repo";
import { MAX_CAPTION, MAX_SECTION_PHOTOS } from "../../schema";
import { useEditor } from "./context";

const src = (assetId: string) => `/api/media/${assetId}`;

/** Beside the title: the picture on the cover, or the way to put one there. */
export function CoverPicture({ onOpen }: { onOpen: () => void }) {
  const t = useTranslations("estimates.photos");
  const { dto, editable } = useEditor();
  const cover = dto.photos.find((p) => !p.sectionId);
  const box = "h-16 w-24 shrink-0 overflow-hidden rounded-panel sm:h-20 sm:w-28";
  const picture = cover ? (
    // eslint-disable-next-line @next/next/no-img-element -- authenticated media route
    <img src={`${src(cover.assetId)}?thumb=1`} alt={t("cover")} className="size-full object-cover" />
  ) : null;
  if (!editable)
    return cover ? (
      <a href={src(cover.assetId)} target="_blank" rel="noreferrer" className={cn(box, "block shadow-card")}>
        {picture}
      </a>
    ) : null;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={cover ? t("changeCover") : undefined}
      className={cn(
        box,
        "focus-visible:outline-2 focus-visible:outline-gold-500",
        cover
          ? "shadow-card"
          : "grid place-content-center justify-items-center gap-1 border border-dashed border-ink-300 text-xs text-ink-500 hover:border-gold-500 hover:text-ink-900",
      )}
    >
      {picture ?? (
        <>
          <ImagePlus aria-hidden className="size-5" />
          {t("cover")}
        </>
      )}
    </button>
  );
}

/** Under a section's heading: its pictures as they will be printed. */
export function SectionPictures({ sectionId, onOpen }: { sectionId: string; onOpen: () => void }) {
  const t = useTranslations("estimates.photos");
  const { dto, editable } = useEditor();
  const photos = dto.photos.filter((p) => p.sectionId === sectionId);
  if (!photos.length) return null;
  return (
    <ul className="flex flex-wrap gap-2 border-b border-ink-200 px-4 py-3" data-testid="section-photos">
      {photos.map((p, i) => {
        const name = p.caption ?? t("numbered", { n: i + 1 });
        const picture = (
          // eslint-disable-next-line @next/next/no-img-element -- authenticated media route
          <img src={`${src(p.assetId)}?thumb=1`} alt={name} className="size-full object-cover" />
        );
        const box =
          "block h-14 w-28 overflow-hidden rounded-control shadow-card focus-visible:outline-2 focus-visible:outline-gold-500";
        return (
          <li key={p.id}>
            {editable ? (
              <button type="button" onClick={onOpen} aria-label={`${t("menu")} — ${name}`} className={box}>
                {picture}
              </button>
            ) : (
              <a href={src(p.assetId)} target="_blank" rel="noreferrer" className={box}>
                {picture}
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function PicturesDialog({ sectionId, onDone }: { sectionId: string | null; onDone: () => void }) {
  const t = useTranslations("estimates.photos");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const { dto, mutate, pending, error } = useEditor();
  const [ask, confirmDialog] = useConfirm();
  const picker = useRef<HTMLInputElement>(null);
  const [captions, setCaptions] = useState<Record<string, string>>({});
  const photos = dto.photos.filter((p) => p.sectionId === sectionId);
  const section = dto.sections.find((s) => s.id === sectionId);
  const room = sectionId ? MAX_SECTION_PHOTOS - photos.length : 1;
  const edited = photos.filter((p) => (captions[p.id]?.trim() ?? p.caption ?? "") !== (p.caption ?? ""));

  const add = (files: File[]) => {
    if (!files.length) return;
    mutate(
      async () => {
        let last;
        for (const file of files) {
          const form = new FormData();
          await setImage(form, file);
          form.set("clientMutationId", crypto.randomUUID());
          if (sectionId) form.set("sectionId", sectionId);
          last = await sendForm<{ editor: EditorDto }>(`/api/estimates/${dto.version.id}/photos`, form);
          if (!last.ok) return last;
        }
        return last!;
      },
      undefined,
      { inline: true },
    );
  };
  const remove = async (photoId: string) => {
    if (!(await ask({ title: t("removeTitle"), body: t("removeBody"), action: tc("remove"), danger: true }))) return;
    mutate(() => removePhotoAction({ photoId }), undefined, { inline: true });
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!edited.length) return onDone();
    const list = edited.map((p) => ({ photoId: p.id, caption: captions[p.id]!.trim() || null }));
    mutate(() => setPhotoCaptionsAction({ versionId: dto.version.id, captions: list }), onDone, { inline: true });
  };

  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{section ? t("ofSection", { name: section.titleAr }) : t("cover")}</DialogTitle>
      <DialogDescription>{section ? t("sectionHint", { n: MAX_SECTION_PHOTOS }) : t("coverHint")}</DialogDescription>
      <form className="mt-6 space-y-4" onSubmit={save} aria-busy={pending || undefined}>
        <ul className={cn("grid gap-4", section && "sm:grid-cols-2")}>
          {photos.map((p, i) => (
            <li key={p.id} className="space-y-2" data-testid="photo">
              <div className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
                <img
                  src={section ? `${src(p.assetId)}?thumb=1` : src(p.assetId)}
                  alt={p.caption ?? t("numbered", { n: i + 1 })}
                  // the frames of the printed page: a strip under a section, the whole sheet on the cover
                  className={cn("w-full rounded-panel object-cover", section ? "aspect-[88/42]" : "aspect-[297/210]")}
                />
                <Button
                  type="button"
                  size="icon-sm"
                  variant="secondary"
                  aria-label={`${tc("remove")} — ${p.caption ?? t("numbered", { n: i + 1 })}`}
                  disabled={pending}
                  onClick={() => void remove(p.id)}
                  className="absolute end-2 top-2"
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
              {section ? (
                <Field id={`cap-${p.id}`} label={t("caption")}>
                  <Input
                    id={`cap-${p.id}`}
                    maxLength={MAX_CAPTION}
                    value={captions[p.id] ?? p.caption ?? ""}
                    onChange={(e) => setCaptions((c) => ({ ...c, [p.id]: e.target.value }))}
                  />
                </Field>
              ) : null}
            </li>
          ))}
        </ul>
        <InlineError error={error} />
        <input
          ref={picker}
          type="file"
          hidden
          aria-label={section ? t("ofSection", { name: section.titleAr }) : t("cover")}
          accept={IMAGE_ACCEPT}
          multiple={room > 1}
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            if (files.length > room) toast.info(te("TOO_MANY_PHOTOS"));
            add(files.slice(0, room));
            e.target.value = ""; // picking the same file again must fire a change
          }}
        />
        <div className="flex flex-wrap gap-2">
          {room > 0 ? (
            <Button
              type="button"
              variant={photos.length ? "secondary" : "primary"}
              loading={pending}
              onClick={() => picker.current?.click()}
            >
              <ImagePlus aria-hidden />
              {section ? t("add") : photos.length ? t("changeCover") : t("choose")}
            </Button>
          ) : null}
          {/* a picture is saved as it is chosen; only the words under it wait for this */}
          {section && photos.length ? (
            <Button type="submit" className="ms-auto" disabled={pending}>
              {tc("save")}
            </Button>
          ) : null}
        </div>
      </form>
      {confirmDialog}
    </DialogContent>
  );
}
