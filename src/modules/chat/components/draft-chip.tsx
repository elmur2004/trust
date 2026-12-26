"use client";
/** A file waiting in the composer: uploading, ready, or not uploaded yet (kept with the file, to try again). */
import { FileText, Loader2, RotateCw, X } from "lucide-react";
import { useTranslations } from "next-intl";

export interface Draft {
  /** Also the upload's clientMutationId: trying again never stores the file twice. */
  key: string;
  name: string;
  /** Kept until the upload succeeds: a shot from the camera is nowhere else. */
  file: File;
  fromLibrary: boolean;
  /** Set when the upload finished. */
  mediaId: string | null;
  failed: boolean;
  preview: string | null;
}

const iconButton =
  "grid size-11 shrink-0 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-gold-500 disabled:opacity-50";

export function DraftChip({
  draft: d,
  online,
  onRetry,
  onRemove,
}: {
  draft: Draft;
  online: boolean;
  onRetry: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations("chat");
  return (
    <li
      className={`flex min-h-14 max-w-72 items-center gap-2 rounded-xl border ps-2 ${d.failed ? "border-danger-600" : "border-ink-200"}`}
    >
      {d.preview ? (
        // eslint-disable-next-line @next/next/no-img-element -- local preview
        <img src={d.preview} alt={t("attachment")} className="size-11 rounded-lg object-cover" />
      ) : (
        <FileText aria-hidden className="size-4 shrink-0 text-ink-500" />
      )}
      <span className="min-w-0 flex-1">
        <bdi className="block truncate text-sm text-ink-900">{d.name}</bdi>
        {d.failed ? <span className="block text-xs text-danger-600">{t("uploadFailed")}</span> : null}
      </span>
      {d.failed ? (
        <button
          type="button"
          className={iconButton}
          disabled={!online}
          aria-label={t("retryUpload", { name: d.name })}
          onClick={onRetry}
        >
          <RotateCw aria-hidden className="size-4" />
        </button>
      ) : d.mediaId ? null : (
        <span role="status">
          <Loader2 aria-hidden className="size-4 animate-spin text-ink-500" />
          <span className="sr-only">{t("uploading")}</span>
        </span>
      )}
      <button
        type="button"
        className={iconButton}
        aria-label={t("removeAttachment", { name: d.name })}
        onClick={onRemove}
      >
        <X aria-hidden className="size-4" />
      </button>
    </li>
  );
}
