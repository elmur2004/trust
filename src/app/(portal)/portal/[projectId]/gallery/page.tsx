import { getTranslations } from "next-intl/server";
import { requirePortalCtx } from "@/lib/auth/session";
import { PortalGallery } from "@/modules/media/components/portal-gallery";
import { pageSize } from "@/modules/media/links";
import { portalGallery, portalGalleryInfo } from "@/modules/portal/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "portalGallery");

/** `?s=` of the photos that belong to no section (the component uses the same mark). */
const NO_SECTION = "-";

/** Approved photos of the project (watermarked by /api/media/:id), by date or by section. */
export default async function PortalProjectGallery({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const ctx = await requirePortalCtx();
  const { projectId } = await params;
  const t = await getTranslations("portalGallery");
  const sp = await searchParams;
  const view = sp.by === "section" ? "section" : "date";
  const take = pageSize(sp.n);
  const info = await portalGalleryInfo(ctx, projectId);
  const asked = sp.s === NO_SECTION ? null : sp.s;
  const chosen = info.sections.find((s) => s.title === asked) ?? info.sections[0];
  const section = chosen?.title ?? null;
  const photos = await portalGallery(ctx, projectId, take, view === "section" ? { section } : {});
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl text-ink-900">{t("title")}</h1>
      <PortalGallery
        key={`${view}:${section}`} // another view starts with nothing selected
        projectId={projectId}
        photos={photos}
        total={view === "section" ? (chosen?.count ?? 0) : info.total}
        allTotal={info.total}
        zipMax={info.zipMax}
        take={take}
        view={view}
        sections={info.sections}
        section={section}
      />
    </div>
  );
}
