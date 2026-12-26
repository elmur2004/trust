"use client";
/**
 * "صور الموقع": shoot progress photos one after another; each is its own outbox item (sent when the signal allows,
 * deduplicated by clientMutationId — docs/modules/10 Acceptance "30 photos on 3G"). Below, the day's photos of the
 * site, where one is marked for the client ("رشّحها للعميل"), with or without signal.
 */
import { Check, Star } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { CameraCapture } from "@/field/camera";
import type { OutboxItem } from "@/field/outbox/db";
import { enqueue, flush, watchOutbox } from "@/field/outbox/outbox";
import { queuePhoto } from "@/field/photos";
import { dayEntries, isSuggested, SUGGEST_URL, UPLOAD_URL, type DayEntry, type DayPhoto } from "../day-photos";

export function FieldPhotos({
  project,
  photos,
  canShoot,
}: {
  project: { id: string; name: string; code: string };
  /** Today's photos of the site as the server knows them. */
  photos: DayPhoto[];
  canShoot: boolean;
}) {
  const t = useTranslations("field.photos");
  const [taken, setTaken] = useState<{ key: string; url: string }[]>([]);
  const [marks, setMarks] = useState<Record<string, boolean>>({});
  const [queue, setQueue] = useState<OutboxItem[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const made = useRef(new Map<string, string>());

  useEffect(
    () =>
      watchOutbox((items) => {
        // photos queued before this page was opened are shown from the phone itself
        const urls: Record<string, string> = {};
        for (const it of items) {
          if (it.url !== UPLOAD_URL || !it.file) continue;
          let url = made.current.get(it.id);
          if (!url) made.current.set(it.id, (url = URL.createObjectURL(it.file.blob)));
          urls[it.id] = url;
        }
        setPreviews(urls);
        setQueue(items);
      }),
    [],
  );

  const shots = taken.map((x) => x.key);
  const entries = dayEntries(project.id, photos, shots, queue);
  const preview = (e: DayEntry) =>
    e.server
      ? `/api/media/${e.server.id}?thumb=1`
      : (taken.find((x) => x.key === e.key)?.url ?? previews[e.key] ?? undefined);

  const suggest = async (e: DayEntry, suggested: boolean) => {
    setMarks((m) => ({ ...m, [e.key]: suggested }));
    await enqueue({
      url: SUGGEST_URL,
      body: {
        ...(e.server ? { mediaId: e.server.id } : { photoMutationId: e.key }),
        suggested,
        clientMutationId: crypto.randomUUID(),
      },
      label: t(suggested ? "suggestLabel" : "unsuggestLabel", { site: project.name }),
    });
  };

  return (
    <div className="space-y-4">
      <Card className="space-y-1">
        <p className="font-medium text-ink-900">{project.name}</p>
        {canShoot ? <p className="text-base text-ink-700">{t("hint")}</p> : null}
        <p role="status" aria-live="polite" className="text-base font-medium text-ink-900" data-testid="photo-count">
          {t("taken", { n: entries.length })}
        </p>
      </Card>
      {canShoot ? (
        <CameraCapture
          facing="environment"
          stamp={project.code}
          label={t("take")}
          onCapture={async (p) => {
            const key = await queuePhoto(project.id, p, t("label", { site: project.name }));
            setTaken((xs) => [...xs, { key, url: p.url }]);
            void flush();
          }}
        />
      ) : null}
      {entries.length ? (
        <section aria-labelledby="today-photos" className="space-y-2">
          <h2 id="today-photos" className="font-medium text-ink-900">
            {t("today")}
          </h2>
          <p className="text-sm text-ink-500">{t("suggestHint")}</p>
          <ul className="grid grid-cols-2 gap-3">
            {entries.map((e, k) => {
              const published = e.server?.visibility === "CLIENT_APPROVED";
              const on = isSuggested(e, queue, marks);
              return (
                <li key={e.key} className="space-y-1">
                  {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route or a local blob */}
                  <img
                    src={preview(e)}
                    alt={t("photoAlt", { n: entries.length - k })}
                    loading="lazy"
                    className="aspect-square w-full rounded-2xl bg-ink-100 object-cover"
                  />
                  {e.waiting ? <p className="text-xs text-ink-500">{t("waiting")}</p> : null}
                  {e.refused ? <p className="text-xs text-danger-600">{t("refused")}</p> : null}
                  {published ? (
                    <StatusChip tone="success">{t("published")}</StatusChip>
                  ) : e.refused ? null : (
                    <Button
                      type="button"
                      variant="secondary"
                      aria-pressed={on}
                      className="min-h-11 w-full aria-pressed:border-gold-500 aria-pressed:bg-gold-500/15"
                      onClick={() => void suggest(e, !on)}
                    >
                      {on ? <Check aria-hidden /> : <Star aria-hidden />}
                      {on ? t("suggested") : t("suggest")}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
