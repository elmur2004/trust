import { z } from "zod";
import { Card } from "@/components/ui/skeleton";
import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { Gallery } from "@/modules/media/components/gallery";
import { projectPhotos } from "@/modules/media/gallery";
import { projectFor } from "@/modules/projects/cached";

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
  const v = filter.parse((await searchParams).v);
  const rows = await projectPhotos(ctx, p.id, { visibility: v });
  return (
    <Card>
      <Gallery
        projectId={p.id}
        filter={v ?? "all"}
        canPublish={can(ctx, "media.publishToClient")}
        photos={rows.map((m) => ({
          id: m.id,
          takenAt: m.takenAt?.toISOString() ?? null,
          visibility: m.visibility,
          task: m.task?.title ?? null,
        }))}
      />
    </Card>
  );
}
