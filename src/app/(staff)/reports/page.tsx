import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { PageHeader } from "@/components/trust/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { QueueFilters } from "@/modules/reports/components/filters";
import { ReviewQueue } from "@/modules/reports/components/review";
import { reviewQueue } from "@/modules/reports/repo";

export const generateMetadata = titleFrom("reports", "title");

const pill =
  "flex min-h-11 items-center rounded-full border border-ink-200 px-4 aria-[current=page]:border-ink-950 aria-[current=page]:bg-ink-950 aria-[current=page]:text-cream";

/** Nightly review, exception-first (opens on what needs attention, with a toggle to show all). */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const ctx = await requirePermission("report.view", LIST);
  const t = await getTranslations("reports");
  const sp = z
    .object({
      all: z.literal("1").optional(),
      project: z.string().max(64).optional(),
      engineer: z.string().max(64).optional(),
      date: z.iso.date().optional().catch(undefined),
    })
    .parse(await searchParams);
  const { all, project, engineer, date } = sp;
  const q = await reviewQueue(ctx, {
    filter: all ? "all" : "attention",
    projectId: project,
    authorId: engineer,
    date,
  });
  // the two tabs keep the filters
  const href = (showAll: boolean) => {
    const p = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => !!e[1] && e[0] !== "all"));
    if (showAll) p.set("all", "1");
    return p.size ? `/reports?${p}` : "/reports";
  };
  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("hint")}
        actions={
          can(ctx, "report.review") ? (
            <Button asChild variant="secondary" size="sm">
              <Link href="/reports/month">{t("month")}</Link>
            </Button>
          ) : null
        }
      />
      <QueueFilters projects={q.options.projects} engineers={q.options.engineers} />
      <nav aria-label={t("title")} className="mb-3 flex flex-wrap gap-2 text-sm">
        <Link href={href(false)} aria-current={!all ? "page" : undefined} className={pill}>
          {t("attention", { n: q.counts.attention })}
        </Link>
        <Link href={href(true)} aria-current={all ? "page" : undefined} className={pill}>
          {t("clean", { n: q.counts.clean })}
        </Link>
        <span className="px-2 py-2 text-ink-500">{t(date ? "reviewedDay" : "reviewed", { n: q.counts.reviewed })}</span>
      </nav>
      <Card className="overflow-clip p-0 md:p-0">
        <ReviewQueue rows={q.rows} canReview={can(ctx, "report.review")} />
      </Card>
    </>
  );
}
