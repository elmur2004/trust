import { getTranslations } from "next-intl/server";
import { NotificationPrefs } from "@/components/shells/notification-prefs";
import { PageHeader } from "@/components/trust/page-header";
import { Card } from "@/components/ui/skeleton";
import { requireCtx } from "@/lib/auth/session";

export default async function NotificationSettingsPage() {
  await requireCtx();
  const t = await getTranslations("notifications");
  return (
    <>
      <PageHeader title={t("prefsTitle")} subtitle={t("prefsHint")} />
      <Card>
        <NotificationPrefs />
      </Card>
    </>
  );
}
