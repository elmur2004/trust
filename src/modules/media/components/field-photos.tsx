"use client";
/**
 * "صور الموقع": shoot progress photos one after another; each is its own outbox item (sent when the signal allows,
 * deduplicated by clientMutationId — docs/modules/10 Acceptance "30 photos on 3G").
 */
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Card } from "@/components/ui/skeleton";
import { CameraCapture } from "@/field/camera";
import { flush } from "@/field/outbox/outbox";
import { queuePhoto } from "@/field/photos";

export function FieldPhotos({ project }: { project: { id: string; name: string; code: string } }) {
  const t = useTranslations("field.photos");
  const [count, setCount] = useState(0);
  const [last, setLast] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <Card className="space-y-1">
        <p className="font-medium text-ink-900">{project.name}</p>
        <p className="text-base text-ink-700">{t("hint")}</p>
        <p role="status" aria-live="polite" className="text-base font-medium text-ink-900" data-testid="photo-count">
          {t("taken", { n: count })}
        </p>
      </Card>
      <CameraCapture
        facing="environment"
        stamp={project.code}
        label={t("take")}
        onCapture={async (p) => {
          await queuePhoto(project.id, p, t("label", { site: project.name }));
          setCount((n) => n + 1);
          setLast(p.url);
          void flush();
        }}
      />
      {last ? (
        // eslint-disable-next-line @next/next/no-img-element -- local blob preview of the last shot
        <img src={last} alt="" className="mx-auto max-h-40 rounded-2xl" />
      ) : null}
    </div>
  );
}
