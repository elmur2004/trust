import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { PageHeader } from "@/components/trust/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { ReviewQueue } from "@/modules/reports/components/review";
import { reviewQueue } from "@/modules/reports/repo";

export const generateMetadata = titleFrom("reports", "title");

const pill =
  "flex min-h-11 items-center rounded-full border border-ink-200 px-4 aria-[current=page]:border-ink-950 aria-[current=page]:bg-ink-950 aria-[current=page]:text-cream";

/** Nightly review, exception-first (opens on what needs attention, with a toggle to show all). */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const ctx = await requirePermission("report.view", LIST);
  const t = await getTranslations("reports");
  const { all } = z.object({ all: z.literal("1").optional() }).parse(await searchParams);
  const q = await reviewQueue(ctx, { filter: all ? "all" : "attention" });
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
      <nav aria-label={t("title")} className="mb-3 flex flex-wrap gap-2 text-sm">
        <Link href="/reports" aria-current={!all ? "page" : undefined} className={pill}>
          {t("attention", { n: q.counts.attention })}
        </Link>
        <Link href="/reports?all=1" aria-current={all ? "page" : undefined} className={pill}>
          {t("clean", { n: q.counts.clean })}
        </Link>
        <span className="px-2 py-2 text-ink-500">{t("reviewed", { n: q.counts.reviewed })}</span>
      </nav>
      <Card className="overflow-hidden p-0 md:p-0">
        <ReviewQueue rows={q.rows} canReview={can(ctx, "report.review")} />
      </Card>
    </>
  );
}
