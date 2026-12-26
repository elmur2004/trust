"use client";
/**
 * Camera capture for attendance (getUserMedia only — no file picker, no gallery). The frame is stamped on a canvas
 * with the nonce, Cairo time and project code before it leaves the phone (JPEG 0.8, max 1600 px).
 */
import { Camera, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { watchGrantedPosition } from "./position";

export interface CapturedPhoto {
  blob: Blob;
  url: string;
  /** The moment of the shutter, by the phone's clock. */
  takenAt?: string;
  /** Where the phone was, only when location was already allowed: the camera never asks for it. */
  lat?: number;
  lng?: number;
}

const stampTime = () =>
  new Intl.DateTimeFormat("en-GB", {
    dateStyle: "short",
    timeStyle: "medium",
    timeZone: "Africa/Cairo",
  }).format(new Date());

export function CameraCapture({
  facing,
  stamp,
  label,
  onCapture,
}: {
  facing: "user" | "environment";
  stamp: string;
  label: string;
  onCapture: (p: CapturedPhoto) => void;
}) {
  const t = useTranslations("field.attendance");
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState(facing);
  const [attempt, setAttempt] = useState(0);
  const position = useRef<ReturnType<typeof watchGrantedPosition> | null>(null);
  useEffect(() => {
    const watcher = watchGrantedPosition(navigator);
    position.current = watcher;
    return watcher.stop;
  }, []);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let live = true;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: mode, width: { ideal: 1600 } },
          audio: false,
        });
        if (!live) return stream.getTracks().forEach((tr) => tr.stop());
        if (video.current) {
          video.current.srcObject = stream;
          // the shutter enables on "playing" (frames have a size), not when play() resolves
          await video.current.play().catch(() => undefined);
        }
      } catch {
        setError(t("cameraDenied"));
      }
    })();
    return () => {
      live = false;
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [mode, t, attempt]);

  const shoot = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const scale = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
    const w = Math.round(v.videoWidth * scale);
    const h = Math.round(v.videoHeight * scale);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d")!;
    g.drawImage(v, 0, 0, w, h);
    const band = Math.max(28, Math.round(h * 0.06));
    g.fillStyle = "rgba(0,0,0,0.55)";
    g.fillRect(0, h - band, w, band);
    g.fillStyle = "#fff";
    g.font = `${Math.round(band * 0.5)}px sans-serif`;
    g.textBaseline = "middle";
    g.fillText(`TRUST · ${stamp} · ${stampTime()}`, 12, h - band / 2);
    const shot = { takenAt: new Date().toISOString(), ...position.current?.read() };
    c.toBlob((b) => b && onCapture({ blob: b, url: URL.createObjectURL(b), ...shot }), "image/jpeg", 0.8);
  };

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-2xl bg-ink-950">
        <video
          ref={video}
          playsInline
          muted
          onPlaying={(e) => e.currentTarget.videoWidth > 0 && setReady(true)}
          onResize={(e) => e.currentTarget.videoWidth > 0 && setReady(true)}
          className="aspect-[3/4] max-h-[55dvh] w-full object-cover"
          aria-label={label}
        />
      </div>
      <InlineError error={error} />
      {error ? (
        <Button
          type="button"
          variant="secondary"
          className="min-h-12 w-full"
          onClick={() => (setError(null), setAttempt((a) => a + 1))}
        >
          <RefreshCw aria-hidden />
          {t("cameraRetry")}
        </Button>
      ) : null}
      <div className="flex gap-2">
        <Button type="button" size="lg" className="h-14 flex-1 text-base" disabled={!ready} onClick={shoot}>
          <Camera aria-hidden />
          {label}
        </Button>
        <Button
          type="button"
          size="lg"
          variant="secondary"
          className="h-14"
          aria-label={t("switchCamera")}
          onClick={() => (setReady(false), setMode((m) => (m === "user" ? "environment" : "user")))}
        >
          <RefreshCw aria-hidden />
        </Button>
      </div>
    </div>
  );
}
