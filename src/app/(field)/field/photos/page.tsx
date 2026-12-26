import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { asDbDate, todayCairo } from "@/lib/time";
import { FieldPhotos } from "@/modules/media/components/field-photos";
import { dayPhotos } from "@/modules/media/gallery";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "myPhotos");

/**
 * Site photos: the camera for a site the user is checked in at; after check-out the day's photos of that site can
 * still be marked for the client.
 */
export default async function FieldPhotosPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const ctx = await requirePermission("media.upload", LIST);
  const t = await getTranslations("field.photos");
  const tt = await getTranslations("field.tasks");
  const { projectId } = z.object({ projectId: z.string().min(1).max(64).optional() }).parse(await searchParams);
  const today = await db.attendanceSession.findMany({
    where: { userId: ctx.userId, workDate: asDbDate(todayCairo()), ...(projectId ? { projectId } : {}) },
    orderBy: { checkInAt: "desc" },
    select: { checkOutAt: true, project: { select: { id: true, name: true, code: true } } },
  });
  // a site they were moved off during the day is no longer theirs to photograph
  const sessions = today.filter((s) => can(ctx, "media.upload", { projectId: s.project.id }));
  const open = sessions.find((s) => !s.checkOutAt);
  const site = (open ?? sessions[0])?.project;
  return (
    <div className="space-y-4">
      <h1 className="font-display text-xl text-ink-900">{t("title")}</h1>
      {open ? null : (
        <Card className="space-y-3">
          <p className="text-ink-700">{t("noSite")}</p>
          <Button asChild className="min-h-12 w-full">
            <Link href="/field">{tt("goCheckIn")}</Link>
          </Button>
        </Card>
      )}
      {site ? <FieldPhotos project={site} photos={await dayPhotos(ctx, site.id)} canShoot={!!open} /> : null}
    </div>
  );
}
