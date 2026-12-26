"use client";
import { Camera, Send, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { CameraCapture, type CapturedPhoto } from "@/field/camera";
import { useRefusalText } from "@/field/kept-notice";
import { keepPages } from "@/field/pages";
import { mediaStep } from "@/field/photos";
import { sendWrite, type Step } from "@/field/send";

const STATUSES = ["RUNNING", "MATERIALS_ON_THE_WAY", "NO_WORK_TODAY"] as const;
/** The most photos one status carries (the server's limit). */
const MAX_PHOTOS = 6;

type Photo = CapturedPhoto & { id: string };

/** Morning status (07:00–07:30): photos and status go together, and wait in the outbox when there is no signal. */
export function MorningForm({ projects }: { projects: { id: string; name: string; code: string }[] }) {
  const t = useTranslations("field.morning");
  const te = useTranslations("errors");
  const refusal = useRefusalText();
  const router = useRouter();
  useEffect(() => void keepPages(["/field/morning"]), []);
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [status, setStatus] = useState<(typeof STATUSES)[number]>("RUNNING");
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const project = projects.find((p) => p.id === projectId);

  if (projects.length === 0)
    return (
      <Card>
        <p className="text-sm text-ink-500">{t("noSites")}</p>
      </Card>
    );

  const send = async () => {
    if (status === "NO_WORK_TODAY" && !note.trim()) return setError(te("REASON_REQUIRED"));
    setBusy(true);
    setError(null);
    const label = `${t("title")} — ${project?.name ?? ""}`;
    const steps: Step[] = [
      ...photos.map((p) => mediaStep(projectId, p.blob, label, "PHOTO", p.id, p)),
      {
        url: "/api/v1/field/morning-status",
        body: { projectId, status, note: note || null, mediaRefs: photos.map((p) => p.id) },
        label,
      },
    ];
    const r = await sendWrite(steps);
    setBusy(false);
    // refused: the form keeps what was typed and shot, and nothing is left in the queue
    if (r.state === "refused") return setError(refusal(r));
    toast.success(r.state === "queued" ? t("queued") : t("sent"));
    router.push("/field");
  };

  return (
    <Card className="space-y-4">
      {projects.length > 1 ? (
        <div role="group" aria-label={t("site")} className="flex flex-wrap gap-2">
          {projects.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={p.id === projectId}
              onClick={() => setProjectId(p.id)}
              className="min-h-12 rounded-full border border-ink-200 px-4 text-sm aria-pressed:border-ink-950 aria-pressed:bg-ink-950 aria-pressed:text-cream"
            >
              {p.name}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-ink-700">{project?.name}</p>
      )}
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium text-ink-700">{t("status")}</legend>
        {STATUSES.map((s) => (
          <label
            key={s}
            className="flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border border-ink-200 px-4 has-[:checked]:border-ink-950 has-[:checked]:bg-ink-100 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-gold-500"
          >
            <input
              type="radio"
              name="morning"
              className="size-5 accent-ink-950"
              checked={status === s}
              onChange={() => setStatus(s)}
            />
            <span className="text-base text-ink-900">{t(`statuses.${s}`)}</span>
          </label>
        ))}
      </fieldset>
      <Field id="mo-note" label={status === "NO_WORK_TODAY" ? t("reason") : t("note")}>
        <Textarea
          id="mo-note"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          required={status === "NO_WORK_TODAY"}
        />
      </Field>
      {photos.length ? (
        <ul className="grid grid-cols-3 gap-2">
          {photos.map((p, i) => (
            <li key={p.id} className="space-y-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
              <img
                src={p.url}
                alt={t("photoN", { n: i + 1 })}
                className="aspect-square w-full rounded-2xl object-cover"
              />
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 w-full"
                aria-label={t("removePhotoN", { n: i + 1 })}
                onClick={() => setPhotos((all) => all.filter((x) => x.id !== p.id))}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {camera ? (
        <CameraCapture
          facing="environment"
          stamp={project?.code ?? ""}
          label={t("takePhoto")}
          onCapture={(p) => {
            setPhotos((all) => [...all, { ...p, id: crypto.randomUUID() }]);
            setCamera(false);
          }}
        />
      ) : photos.length < MAX_PHOTOS ? (
        <Button type="button" variant="secondary" size="lg" className="h-12 w-full" onClick={() => setCamera(true)}>
          <Camera aria-hidden />
          {photos.length ? t("addAnother") : t("addPhoto")}
        </Button>
      ) : null}
      <InlineError error={error} />
      <Button size="lg" className="h-14 w-full text-base" loading={busy} onClick={send}>
        <Send aria-hidden className="rtl:-scale-x-100" />
        {t("send")}
      </Button>
    </Card>
  );
}
