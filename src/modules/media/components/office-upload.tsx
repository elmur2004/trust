"use client";
/**
 * Photos already on a computer or phone, several at once, into the project gallery. They are marked
 * "مرفوعة من المكتب"; the field app stays camera only.
 */
import { ImageUp, Loader2, RotateCcw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/actions/define-action";
import { useErrorText } from "@/lib/actions/use-action";
import { IMAGE_ACCEPT, uploadMedia } from "@/lib/upload";

interface Failed {
  key: string;
  file: File;
  reason: string;
}

export function OfficeUpload({ projectId }: { projectId: string }) {
  const t = useTranslations("gallery.upload");
  const errorText = useErrorText();
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState<Failed[]>([]);

  // one after another: a phone on mobile data and the server's image work both prefer it
  const send = async (files: { key: string; file: File }[]) => {
    if (!files.length) return;
    let sent = 0;
    const errors: Failed[] = [];
    for (const [k, f] of files.entries()) {
      setProgress({ done: k + 1, total: files.length });
      const r = await uploadMedia(f.file, {
        kind: "PHOTO",
        target: { projectId },
        clientMutationId: f.key, // the same key on retry: never stored twice
        fromLibrary: true,
      });
      if (r.ok) sent += 1;
      else errors.push({ ...f, reason: errorText(r as Extract<ActionResult<unknown>, { ok: false }>) });
    }
    setProgress(null);
    setFailed((xs) => [...xs.filter((x) => !files.some((f) => f.key === x.key)), ...errors]);
    if (sent) {
      toast.success(t("done", { n: sent }));
      router.refresh();
    }
  };

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="secondary"
        className="min-h-11"
        disabled={!!progress}
        onClick={() => {
          if (picker.current) picker.current.value = ""; // picking the same files again must fire a change
          picker.current?.click();
        }}
      >
        {progress ? <Loader2 aria-hidden className="animate-spin" /> : <ImageUp aria-hidden />}
        {t("button")}
      </Button>
      <input
        ref={picker}
        type="file"
        hidden
        multiple
        accept={IMAGE_ACCEPT}
        aria-label={t("button")}
        onChange={(e) => void send([...(e.target.files ?? [])].map((file) => ({ key: crypto.randomUUID(), file })))}
      />
      <p role="status" aria-live="polite" className="text-sm text-ink-700">
        {progress ? t("progress", progress) : null}
      </p>
      {failed.length ? (
        <div role="alert" className="space-y-2 rounded-2xl border border-danger-600/40 p-3 text-sm">
          <p className="font-medium text-danger-600">{t("failed", { n: failed.length })}</p>
          <ul className="space-y-1">
            {failed.map((f) => (
              <li key={f.key} className="text-ink-700">
                <bdi>{f.file.name}</bdi> — {f.reason}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" disabled={!!progress} onClick={() => void send(failed)}>
              <RotateCcw aria-hidden />
              {t("retry")}
            </Button>
            <Button type="button" variant="ghost" disabled={!!progress} onClick={() => setFailed([])}>
              <X aria-hidden />
              {t("dismiss")}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
