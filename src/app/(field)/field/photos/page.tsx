import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { asDbDate, todayCairo } from "@/lib/time";
import { FieldPhotos } from "@/modules/media/components/field-photos";

/** Site photos: only for a site the user is checked in at today. */
export default async function FieldPhotosPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const ctx = await requirePermission("media.upload", LIST);
  const t = await getTranslations("field.photos");
  const tt = await getTranslations("field.tasks");
  const { projectId } = z.object({ projectId: z.string().min(1).max(64).optional() }).parse(await searchParams);
  const s = await db.attendanceSession.findFirst({
    where: {
      userId: ctx.userId,
      workDate: asDbDate(todayCairo()),
      checkOutAt: null,
      ...(projectId ? { projectId } : {}),
    },
    select: { project: { select: { id: true, name: true, code: true } } },
  });
  return (
    <div className="space-y-4">
      <h1 className="font-display text-xl text-ink-900">{t("title")}</h1>
      {s ? (
        <FieldPhotos project={s.project} />
      ) : (
        <Card className="space-y-3">
          <p className="text-ink-700">{t("noSite")}</p>
          <Button asChild className="min-h-12 w-full">
            <Link href="/field">{tt("goCheckIn")}</Link>
          </Button>
        </Card>
      )}
    </div>
  );
}
