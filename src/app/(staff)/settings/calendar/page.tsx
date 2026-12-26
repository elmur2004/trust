import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { requirePermission } from "@/lib/auth/session";
import { calendar } from "@/modules/settings/calendar";
import { CalendarEditor } from "@/modules/settings/components/calendar-editor";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "calendar");

export default async function CalendarPage() {
  const ctx = await requirePermission("settings.manage");
  const t = await getTranslations("settings");
  const c = await calendar(ctx);
  return (
    <div className="space-y-4">
      <Link href="/settings" className="inline-flex min-h-11 items-center gap-1 text-sm text-ink-500 hover:underline">
        <ChevronRight aria-hidden className="size-4 ltr:-scale-x-100" />
        {t("title")}
      </Link>
      <PageHeader title={t("groups.calendar")} subtitle={t("groupHints.calendar")} />
      <CalendarEditor holidays={c.holidays} schedules={c.schedules} />
    </div>
  );
}
