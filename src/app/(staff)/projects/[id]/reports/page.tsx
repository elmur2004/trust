import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DateText } from "@/components/trust/date-text";
import { Card } from "@/components/ui/skeleton";
import { LIST, scopedProjectWhere } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { addDays, asDbDate, dateOnly, todayCairo } from "@/lib/time";
import { FlagChips, ReportStatus } from "@/modules/reports/components/review";
import { projectFor } from "@/modules/projects/cached";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "projectReports");

/** The site's reports of the last two weeks (every status). */
export default async function ProjectReportsPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("report.view", LIST);
  const { id } = await params;
  const p = await projectFor(ctx, id);
  const t = await getTranslations("reports");
  const rows = await db.dailyReport.findMany({
    where: {
      projectId: p.id,
      project: scopedProjectWhere(ctx),
      // the last two weeks, and anything older that still waits for a decision
      OR: [
        { workDate: { gte: asDbDate(addDays(todayCairo(), -13)) } },
        { status: { in: ["SUBMITTED", "INCOMPLETE"] } },
      ],
      ...(ctx.role === "SITE_ENGINEER" ? { authorId: ctx.userId } : {}),
    },
    select: { id: true, workDate: true, status: true, flags: true, author: { select: { name: true } } },
    orderBy: [{ workDate: "desc" }, { createdAt: "asc" }],
  });
  return (
    <Card className="p-0 md:p-0">
      {rows.length === 0 ? (
        <p className="p-6 text-center text-sm text-ink-500">{t("projectEmpty")}</p>
      ) : (
        <ul className="divide-y divide-ink-100">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 p-3">
              <Link
                href={`/reports/${r.id}`}
                className="flex min-h-11 min-w-0 flex-1 basis-60 flex-wrap items-center gap-x-1 font-medium text-ink-900 hover:underline"
              >
                <DateText value={dateOnly(r.workDate)} weekday /> · {r.author.name}
              </Link>
              <FlagChips flags={r.flags} />
              <ReportStatus status={r.status} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
