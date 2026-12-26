import { z } from "zod";
import { Card } from "@/components/ui/skeleton";
import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { Gallery } from "@/modules/media/components/gallery";
import { OfficeUpload } from "@/modules/media/components/office-upload";
import { countPhotos, projectPhotos, publishSections, zipMaxFiles } from "@/modules/media/gallery";
import { pageSize } from "@/modules/media/links";
import { projectFor } from "@/modules/projects/cached";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "projectPhotos");

const filter = z.enum(["PENDING_CLIENT", "CLIENT_APPROVED", "INTERNAL", "HIDDEN"]).optional();

export default async function ProjectPhotosPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const ctx = await requirePermission("project.view", LIST);
  const { id } = await params;
  const p = await projectFor(ctx, id);
  const sp = await searchParams;
  const v = filter.parse(sp.v);
  const take = pageSize(sp.n);
  const canPublish = can(ctx, "media.publishToClient");
  const canDownload = can(ctx, "media.download", { projectId: p.id });
  const [rows, total, allTotal, zipMax, sections] = await Promise.all([
    projectPhotos(ctx, p.id, { visibility: v, take }),
    countPhotos(ctx, p.id, { visibility: v }),
    countPhotos(ctx, p.id),
    zipMaxFiles(),
    canPublish ? publishSections(ctx, p.id) : [],
  ]);
  return (
    <Card className="space-y-4">
      {can(ctx, "media.upload", { projectId: p.id }) ? <OfficeUpload projectId={p.id} /> : null}
      <Gallery
        projectId={p.id}
        filter={v ?? "all"}
        canPublish={canPublish}
        canDownload={canDownload}
        total={total}
        allTotal={allTotal}
        zipMax={zipMax}
        take={take}
        sections={sections}
        photos={rows.map((m) => ({
          id: m.id,
          takenAt: m.takenAt?.toISOString() ?? null,
          visibility: m.visibility,
          task: m.task?.title ?? null,
          office: m.fromLibrary && !m.messageId,
        }))}
      />
    </Card>
  );
}
