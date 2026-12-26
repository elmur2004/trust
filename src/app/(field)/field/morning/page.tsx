import { getTranslations } from "next-intl/server";
import { LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { MorningForm } from "@/modules/attendance/components/morning-form";
import { morningSites } from "@/modules/attendance/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "morning");

export default async function MorningPage() {
  const ctx = await requirePermission("attendance.morningPost", LIST);
  const t = await getTranslations("field.morning");
  const projects = await morningSites(ctx);
  return (
    <div className="space-y-4">
      <h1 className="font-display text-xl text-ink-900">{t("title")}</h1>
      <MorningForm projects={projects} />
    </div>
  );
}
