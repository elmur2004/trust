"use client";
/** The site's proof photo (goods, delivery note or damage): the camera only, or a written reason why there is none. */
import { Camera, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/input";
import { CameraCapture, type CapturedPhoto } from "@/field/camera";

export interface Shot extends CapturedPhoto {
  /** The clientMutationId the upload is sent with. */
  id: string;
}

export function PhotoProof({
  label,
  stamp,
  shot,
  onShot,
  reason,
  onReason,
  required,
}: {
  label: string;
  stamp: string;
  shot: Shot | null;
  onShot: (s: Shot | null) => void;
  reason: string;
  onReason: (v: string) => void;
  required: boolean;
}) {
  const t = useTranslations("fieldStore");
  const [camera, setCamera] = useState(false);
  return (
    <div className="space-y-2" role="group" aria-label={label}>
      <p className="text-sm font-medium text-ink-700">{label}</p>
      {camera ? (
        <CameraCapture
          facing="environment"
          stamp={stamp}
          label={t("shoot")}
          onCapture={(p) => {
            onShot({ id: crypto.randomUUID(), ...p });
            setCamera(false);
          }}
        />
      ) : shot ? (
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local blob preview */}
          <img src={shot.url} alt={label} className="size-24 rounded-xl object-cover" />
          <Button type="button" variant="secondary" className="min-h-11" onClick={() => setCamera(true)}>
            <RotateCcw aria-hidden className="rtl:-scale-x-100" />
            {t("retake")}
          </Button>
        </div>
      ) : (
        <Button type="button" variant="secondary" className="min-h-12 w-full" onClick={() => setCamera(true)}>
          <Camera aria-hidden />
          {t("openCamera")}
        </Button>
      )}
      {!shot ? (
        <Field id="no-photo" label={required ? t("noPhotoReason") : t("noPhotoNote")}>
          <Textarea id="no-photo" rows={2} maxLength={300} value={reason} onChange={(e) => onReason(e.target.value)} />
        </Field>
      ) : null}
    </div>
  );
}
