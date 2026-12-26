"use client";
/**
 * Attachments of a form (a receipt, a bill's scan, a signed paper, visit photos): a camera button on phones, a file
 * picker everywhere, a thumbnail or a file name per attachment, and a retry when the upload fails. The files are
 * uploaded at once and the form keeps their media ids; the record that uses them links them when it is saved.
 */
import { Camera, FileText, Loader2, Paperclip, RotateCcw, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/actions/define-action";
import { useErrorText } from "@/lib/actions/use-action";
import { DOCUMENT_ACCEPT, IMAGE_ACCEPT, uploadMedia, type UploadKind, type UploadTarget } from "@/lib/upload";
import { cn } from "@/lib/utils";

export interface Attachment {
  id: string;
  name: string;
  /** Has a thumbnail at /api/media/<id>?thumb=1 (documents show their name instead). */
  image: boolean;
}

interface Pending {
  key: string;
  file: File;
  fromLibrary: boolean;
  error: string | null;
}

export function FileUpload({
  label,
  hint,
  kind,
  target,
  value,
  onChange,
  onBusy,
  max = 1,
  documents = false,
  camera = true,
  required,
  disabled,
  error,
  className,
}: {
  label: string;
  hint?: string;
  kind: UploadKind;
  target?: UploadTarget;
  value: Attachment[];
  onChange: (files: Attachment[]) => void;
  /** True while something is still uploading: the form should hold its save button. */
  onBusy?: (busy: boolean) => void;
  max?: number;
  /** Also accept PDF, XLSX, DOCX and DWG. */
  documents?: boolean;
  /** Offer the phone's camera next to the picker (hidden on computers). */
  camera?: boolean;
  required?: boolean;
  disabled?: boolean;
  /** The form's own message about this field (e.g. "required"). */
  error?: string | null;
  className?: string;
}) {
  const t = useTranslations("upload");
  const errorText = useErrorText();
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const shot = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  // uploads finish out of order: always add to the latest list, not to the one the upload started with
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);

  const busy = pending.some((p) => !p.error);
  const wasBusy = useRef(false);
  useEffect(() => {
    if (busy !== wasBusy.current) onBusy?.((wasBusy.current = busy));
  }, [busy, onBusy]);

  const send = async (p: Pending) => {
    setPending((xs) => [...xs.filter((x) => x.key !== p.key), { ...p, error: null }]);
    const r = await uploadMedia(p.file, { kind, target, clientMutationId: p.key, fromLibrary: p.fromLibrary });
    if (!r.ok) {
      const text = errorText(r as Extract<ActionResult<unknown>, { ok: false }>);
      return setPending((xs) => xs.map((x) => (x.key === p.key ? { ...x, error: text } : x)));
    }
    setPending((xs) => xs.filter((x) => x.key !== p.key));
    const added = { id: r.data.mediaId, name: p.file.name, image: p.file.type.startsWith("image/") };
    const next = max === 1 ? [added] : [...latest.current, added].slice(0, max);
    latest.current = next;
    onChange(next);
  };

  const add = (files: FileList | null, fromLibrary: boolean) => {
    const room = max === 1 ? 1 : max - value.length - pending.length;
    for (const file of [...(files ?? [])].slice(0, Math.max(0, room)))
      void send({ key: crypto.randomUUID(), file, fromLibrary, error: null });
  };

  const full = max > 1 && value.length + pending.length >= max;
  const accept = documents ? `${IMAGE_ACCEPT},${DOCUMENT_ACCEPT}` : IMAGE_ACCEPT;
  const open = (el: HTMLInputElement | null) => {
    if (el) el.value = ""; // picking the same file again must fire a change
    el?.click();
  };
  return (
    <div className={cn("space-y-2", className)} role="group" aria-labelledby={`${id}-label`}>
      <p id={`${id}-label`} className="text-sm font-medium text-ink-700">
        {label}
        {required ? (
          <span className="text-danger-600" aria-hidden>
            {" "}
            *
          </span>
        ) : null}
      </p>
      {hint ? <p className="text-xs text-ink-500">{hint}</p> : null}
      {value.length || pending.length ? (
        <ul className="flex flex-wrap gap-2">
          {value.map((f) => (
            <li key={f.id} className="relative">
              {f.image ? (
                <a href={`/api/media/${f.id}`} target="_blank" rel="noreferrer" className="block rounded-xl">
                  {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
                  <img src={`/api/media/${f.id}?thumb=1`} alt={f.name} className="size-20 rounded-xl object-cover" />
                </a>
              ) : (
                <a
                  href={`/api/media/${f.id}`}
                  className="flex min-h-11 max-w-60 items-center gap-2 rounded-xl border border-ink-200 px-3 py-2 pe-12 text-sm text-ink-900"
                >
                  <FileText aria-hidden className="size-4 shrink-0 text-ink-500" />
                  <bdi className="truncate">{f.name}</bdi>
                </a>
              )}
              <button
                type="button"
                disabled={disabled}
                aria-label={t("remove", { name: f.name })}
                onClick={() => onChange(value.filter((x) => x.id !== f.id))}
                className="absolute end-1 top-1 grid size-7 place-items-center rounded-full bg-ink-950/80 text-cream hover:bg-ink-950 focus-visible:outline-2 focus-visible:outline-gold-500 pointer-coarse:size-9"
              >
                <X aria-hidden className="size-4" />
              </button>
            </li>
          ))}
          {pending.map((p) => (
            <li
              key={p.key}
              className="flex min-h-11 max-w-72 items-center gap-2 rounded-xl border border-ink-200 px-3 py-2 text-sm"
            >
              {p.error ? null : <Loader2 aria-hidden className="size-4 shrink-0 animate-spin text-ink-500" />}
              <span className="min-w-0" role={p.error ? "alert" : "status"}>
                <bdi className="block truncate text-ink-900">{p.file.name}</bdi>
                <span className={p.error ? "text-danger-600" : "text-ink-500"}>{p.error ?? t("uploading")}</span>
              </span>
              {p.error ? (
                <>
                  <Button size="icon-sm" variant="ghost" aria-label={t("retry")} type="button" onClick={() => send(p)}>
                    <RotateCcw aria-hidden />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    type="button"
                    aria-label={t("remove", { name: p.file.name })}
                    onClick={() => setPending((xs) => xs.filter((x) => x.key !== p.key))}
                  >
                    <X aria-hidden />
                  </Button>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {full ? null : (
        <div className="flex flex-wrap gap-2">
          {camera ? (
            <Button
              type="button"
              variant="secondary"
              className="hidden min-h-11 pointer-coarse:inline-flex"
              disabled={disabled}
              onClick={() => open(shot.current)}
            >
              <Camera aria-hidden />
              {t("takePhoto")}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            className="min-h-11"
            disabled={disabled}
            onClick={() => open(picker.current)}
          >
            <Paperclip aria-hidden />
            {value.length && max === 1 ? t("replace") : documents ? t("pickFile") : t("pickPhoto")}
          </Button>
        </div>
      )}
      <input
        ref={picker}
        type="file"
        hidden
        aria-label={label}
        accept={accept}
        multiple={max > 1}
        onChange={(e) => add(e.target.files, true)}
      />
      <input
        ref={shot}
        type="file"
        hidden
        aria-label={`${label} — ${t("takePhoto")}`}
        accept={IMAGE_ACCEPT}
        capture="environment"
        onChange={(e) => add(e.target.files, false)}
      />
      <InlineError error={error} />
    </div>
  );
}
