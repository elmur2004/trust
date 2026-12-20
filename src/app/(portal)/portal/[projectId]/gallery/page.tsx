import { Download } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { requirePortalCtx } from "@/lib/auth/session";
import { dmy } from "@/lib/time";
import { portalGallery } from "@/modules/portal/repo";

/** Approved photos of the project (watermarked by /api/media/:id), grouped by day, with "تنزيل الكل". */
export default async function PortalProjectGallery({ params }: { params: Promise<{ projectId: string }> }) {
  const ctx = await requirePortalCtx();
  const { projectId } = await params;
  const t = await getTranslations("portalGallery");
  const photos = await portalGallery(ctx, projectId);
  const days = [...new Set(photos.map((p) => p.takenOn ?? ""))];
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl text-ink-900">{t("title")}</h1>
        {photos.length ? (
          <Button asChild variant="secondary" size="lg">
            <a href={`/api/media/zip?projectId=${projectId}`}>
              <Download aria-hidden />
              {t("download")}
            </a>
          </Button>
        ) : null}
      </div>
      {photos.length === 0 ? (
        <Card>
          <EmptyState title={t("empty")} />
        </Card>
      ) : (
        days.map((d) => (
          <section key={d} aria-label={d ? dmy(d) : t("title")} className="space-y-2">
            {d ? (
              <h2 className="text-sm font-medium text-ink-700">
                <DateText value={d} />
              </h2>
            ) : null}
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {photos
                .filter((p) => (p.takenOn ?? "") === d)
                .map((m) => (
                  <li key={m.id}>
                    <a
                      href={`/api/media/${m.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="block overflow-hidden rounded-2xl"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
                      <img
                        src={`/api/media/${m.id}?thumb=1`}
                        alt={t("photoAlt", { date: m.takenOn ? dmy(m.takenOn) : "" })}
                        loading="lazy"
                        className="aspect-square w-full object-cover"
                      />
                    </a>
                    {m.caption ? <p className="mt-1 text-xs text-ink-700">{m.caption}</p> : null}
                  </li>
                ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
