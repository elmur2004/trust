"use client";
import { Camera, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { CameraCapture, type CapturedPhoto } from "@/field/camera";
import { api } from "@/field/device";
import { enqueue } from "@/field/outbox/outbox";

const STATUSES = ["RUNNING", "MATERIALS_ON_THE_WAY", "NO_WORK_TODAY"] as const;

/** Morning status (07:00–07:30): outbox-able; photos need a connection in phase 5. */
export function MorningForm({ projects }: { projects: { id: string; name: string; code: string }[] }) {
  const t = useTranslations("field.morning");
  const te = useTranslations("errors");
  const router = useRouter();
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [status, setStatus] = useState<(typeof STATUSES)[number]>("RUNNING");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<CapturedPhoto | null>(null);
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ask, confirmDialog] = useConfirm();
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
    const clientMutationId = crypto.randomUUID();
    const body = {
      projectId,
      status,
      note: note || null,
      clientMutationId,
      capturedAt: new Date().toISOString(),
      mediaIds: [] as string[],
    };
    if (navigator.onLine === false) {
      await enqueue({ url: "/api/v1/field/morning-status", body, label: `${t("title")} — ${project?.name ?? ""}` });
      toast.success(photo ? t("queuedNoPhoto") : t("queued"));
      setBusy(false);
      return router.push("/field");
    }
    if (photo) {
      const form = new FormData();
      form.set("file", photo.blob, "morning.jpg");
      form.set("kind", "PHOTO");
      form.set("projectId", projectId);
      form.set("clientMutationId", crypto.randomUUID());
      const m = await api<{ mediaId: string }>("/api/v1/field/media", { method: "POST", body: form });
      if (m.ok) body.mediaIds = [m.data.mediaId];
      else if (!(await ask({ title: t("photoFailed"), body: t("photoFailedBody"), action: t("sendWithoutPhoto") }))) {
        setBusy(false);
        return;
      }
    }
    const r = await api("/api/v1/field/morning-status", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (!r.ok) {
      if (r.code === "OFFLINE") {
        await enqueue({ url: "/api/v1/field/morning-status", body, label: `${t("title")} — ${project?.name ?? ""}` });
        toast.success(t("queued"));
        return router.push("/field");
      }
      return setError(r.messageAr || te("INTERNAL"));
    }
    toast.success(t("sent"));
    router.push("/field");
  };

  return (
    <Card className="space-y-4">
      {confirmDialog}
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
      {camera && !photo ? (
        <CameraCapture
          facing="environment"
          stamp={project?.code ?? ""}
          label={t("takePhoto")}
          onCapture={(p) => (setPhoto(p), setCamera(false))}
        />
      ) : photo ? (
        <div className="space-y-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
          <img src={photo.url} alt={t("photo")} className="w-full rounded-2xl" />
          <Button
            type="button"
            variant="secondary"
            className="min-h-12 w-full"
            onClick={() => (setPhoto(null), setCamera(true))}
          >
            {t("retake")}
          </Button>
          <Button type="button" variant="ghost" className="min-h-12 w-full" onClick={() => setPhoto(null)}>
            {t("removePhoto")}
          </Button>
        </div>
      ) : (
        <Button type="button" variant="secondary" size="lg" className="h-12 w-full" onClick={() => setCamera(true)}>
          <Camera aria-hidden />
          {t("addPhoto")}
        </Button>
      )}
      <InlineError error={error} />
      <Button size="lg" className="h-14 w-full text-base" loading={busy} onClick={send}>
        <Send aria-hidden className="rtl:-scale-x-100" />
        {t("send")}
      </Button>
    </Card>
  );
}
