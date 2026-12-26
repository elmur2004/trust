import { getTranslations } from "next-intl/server";
import { LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { Onboarding } from "@/modules/attendance/components/onboarding";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "onboarding");

export default async function OnboardingPage() {
  const ctx = await requirePermission("attendance.checkIn", LIST);
  const t = await getTranslations("field.onboarding");
  return (
    <div className="space-y-4">
      <h1 className="font-display text-xl text-ink-900">{t("title")}</h1>
      <Onboarding username={ctx.username ?? ctx.userId} />
    </div>
  );
}
