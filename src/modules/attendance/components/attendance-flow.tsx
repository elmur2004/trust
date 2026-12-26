"use client";
import { CheckCircle2, MapPin, RotateCcw, XCircle } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { CameraCapture, type CapturedPhoto } from "@/field/camera";
import { api, ensureDeviceId, postJson, startSampling, type Sampler } from "@/field/device";

export type FlowKind = "CHECK_IN" | "CHECK_OUT" | "PING";

type Step = "locating" | "selfie" | "site" | "sending" | "done" | "failed";

export interface FlowResult {
  outcome: "PASSED" | "FLAGGED";
  sessionId: string | null;
  pingStatus?: "OK" | "LATE" | null;
}

const ENDPOINT: Record<FlowKind, (pingId?: string) => string> = {
  CHECK_IN: () => "/api/v1/field/attendance/check-in",
  CHECK_OUT: () => "/api/v1/field/attendance/check-out",
  PING: (pingId) => `/api/v1/field/attendance/pings/${pingId}/respond`,
};

/**
 * Online-only attempt (no outbox): nonce → GPS samples → selfie (check-in) → site photo → one multipart request. The
 * GPS watch stays on while the photos are taken and the newest samples are sent. Each server reason code has its
 * Arabic message; the user can start again from scratch.
 */
export function AttendanceFlow({
  kind,
  projectId,
  projectCode,
  pingId,
  onDone,
}: {
  kind: FlowKind;
  projectId: string;
  projectCode: string;
  pingId?: string;
  onDone: (r: FlowResult) => void;
}) {
  const t = useTranslations("field.attendance");
  const [step, setStep] = useState<Step>("locating");
  const [count, setCount] = useState(0);
  const [total, setTotal] = useState(5);
  const [error, setError] = useState<string | null>(null);
  const [failCode, setFailCode] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const nonce = useRef<string | null>(null);
  const [stamp, setStamp] = useState(projectCode);
  const sampler = useRef<Sampler | null>(null);
  const selfie = useRef<CapturedPhoto | null>(null);
  const needsSelfie = kind === "CHECK_IN";

  const fail = useCallback(
    (code: string, message?: string, details?: unknown) => {
      const m = (details as { shortfallM?: number | null } | undefined)?.shortfallM;
      const key = code === "OUTSIDE_FENCE" && (m === null || m === undefined) ? "OUTSIDE_FENCE_UNKNOWN" : code;
      setError(t.has(`errors.${key}`) ? t(`errors.${key}`, { m: m ?? 0 }) : message || t("errors.GENERIC"));
      setFailCode(key);
      setStep("failed");
    },
    [t],
  );

  useEffect(() => {
    let live = true;
    (async () => {
      if (navigator.onLine === false) return fail("OFFLINE");
      const c = await postJson<{ nonce: string; sampleCount: number }>("/api/v1/field/attendance/challenge", {
        projectId,
        kind,
        pingId: pingId ?? null,
      });
      if (!live) return;
      if (!c.ok) return fail(c.code, c.messageAr);
      nonce.current = c.data.nonce;
      setStamp(`${projectCode} · ${c.data.nonce.slice(0, 8)}`);
      // the server accepts at most 10 samples
      const wanted = Math.min(10, Math.max(1, c.data.sampleCount || 5));
      setTotal(wanted);
      sampler.current = startSampling(wanted, (n) => live && setCount(n));
      try {
        await sampler.current.ready;
      } catch (e) {
        return live && fail((e as Error).message);
      }
      if (live) setStep(needsSelfie ? "selfie" : "site");
    })();
    return () => {
      live = false;
      sampler.current?.stop();
    };
  }, [attempt, fail, kind, needsSelfie, pingId, projectId, projectCode]);

  const submit = async (site: CapturedPhoto) => {
    setStep("sending");
    const [deviceId, samples] = await Promise.all([ensureDeviceId(), sampler.current!.take()]);
    sampler.current!.stop();
    const form = new FormData();
    form.set(
      "payload",
      JSON.stringify({
        nonce: nonce.current,
        projectId,
        samples,
        deviceId,
        clientMutationId: crypto.randomUUID(),
        capturedAt: new Date().toISOString(),
      }),
    );
    if (selfie.current) form.set("selfie", selfie.current.blob, "selfie.jpg");
    form.set("site", site.blob, "site.jpg");
    const r = await api<FlowResult>(ENDPOINT[kind](pingId), { method: "POST", body: form });
    if (!r.ok) return fail(r.code, r.messageAr, r.details);
    setStep("done");
    onDone(r.data);
  };

  const restart = () => {
    setError(null);
    setCount(0);
    selfie.current = null;
    setStep("locating");
    setAttempt((a) => a + 1);
  };

  return (
    <div className="space-y-4">
      {step === "locating" ? (
        <div className="space-y-3 text-center">
          <span className="mx-auto grid size-16 place-items-center rounded-full bg-gold-50 text-gold-700 motion-safe:animate-pulse">
            <MapPin aria-hidden className="size-8" />
          </span>
          <p className="font-medium text-ink-900">{t("locating")}</p>
          <p className="text-sm text-ink-500" aria-live="polite">
            {t("samples", { n: count, total })}
          </p>
          <div
            className="mx-auto flex max-w-48 gap-1"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={count}
            aria-label={t("locating")}
          >
            {Array.from({ length: total }, (_, k) => (
              <span key={k} className={`h-2 flex-1 rounded-full ${k < count ? "bg-ink-950" : "bg-ink-200"}`} />
            ))}
          </div>
        </div>
      ) : null}
      {step === "selfie" ? (
        <CameraCapture
          facing="user"
          stamp={stamp}
          label={t("takeSelfie")}
          onCapture={(p) => {
            selfie.current = p;
            setStep("site");
          }}
        />
      ) : null}
      {step === "site" ? (
        <CameraCapture facing="environment" stamp={stamp} label={t("takeSite")} onCapture={submit} />
      ) : null}
      {step === "sending" ? <p className="text-center text-ink-700">{t("sending")}</p> : null}
      {step === "done" ? (
        <p className="flex items-center justify-center gap-2 text-success-600">
          <CheckCircle2 aria-hidden />
          {t("done")}
        </p>
      ) : null}
      {step === "failed" ? (
        <div className="space-y-3 text-center" role="alert">
          <p className="flex items-center justify-center gap-2 font-medium text-danger-600">
            <XCircle aria-hidden />
            {error}
          </p>
          {failCode === "REPORT_REQUIRED" ? (
            <Button asChild size="lg" className="h-14 w-full text-base">
              <Link href={`/field/report?projectId=${projectId}`}>{t("writeReport")}</Link>
            </Button>
          ) : (
            <Button size="lg" className="h-14 w-full text-base" onClick={restart}>
              <RotateCcw aria-hidden className="rtl:-scale-x-100" />
              {t("tryAgain")}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}
