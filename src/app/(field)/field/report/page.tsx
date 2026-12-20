import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { asDbDate, dmy, todayCairo } from "@/lib/time";
import { FieldReport } from "@/modules/reports/components/field-report";
import { ownMissing } from "@/modules/reports/repo";

const q = z.object({ projectId: z.string().min(1).max(64).optional(), workDate: z.iso.date().optional() });

/** Field report: the site from ?projectId, else today's (latest) session site; missing reports listed to write late. */
export default async function FieldReportPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const ctx = await requirePermission("report.submit", LIST);
  const t = await getTranslations("field.report");
  const p = q.parse(await searchParams);
  const last = p.projectId
    ? null
    : await db.attendanceSession.findFirst({
        where: { userId: ctx.userId, workDate: asDbDate(todayCairo()) },
        orderBy: { checkInAt: "desc" },
        select: { projectId: true },
      });
  const projectId = p.projectId ?? last?.projectId ?? null;
  const missing = await ownMissing(ctx);
  return (
    <div className="space-y-4">
      <h1 className="font-display text-xl text-ink-900">{t("title")}</h1>
      {missing.length && !p.workDate ? (
        <Card className="space-y-2">
          <p className="text-sm font-medium text-warning-700">{t("missing")}</p>
          {missing.map((m) => {
            const d = m.workDate.toISOString().slice(0, 10);
            return (
              <Button key={m.id} asChild variant="secondary" className="min-h-12 w-full justify-start">
                <Link href={`/field/report?projectId=${m.project.id}&workDate=${d}`}>
                  {t("writeLate", { date: dmy(d) })} · {m.project.name}
                </Link>
              </Button>
            );
          })}
        </Card>
      ) : null}
      {projectId ? (
        <FieldReport projectId={projectId} workDate={p.workDate} />
      ) : (
        <Card className="space-y-3">
          <p className="text-ink-700">{t("noSession")}</p>
          <Button asChild className="min-h-12 w-full">
            <Link href="/field">{t("backToToday")}</Link>
          </Button>
        </Card>
      )}
    </div>
  );
}
