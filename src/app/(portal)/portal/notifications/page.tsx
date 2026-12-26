import { getTranslations } from "next-intl/server";
import { EnablePush } from "@/components/push/enable-push";
import { NotificationPrefs } from "@/components/shells/notification-prefs";
import { PageHeader } from "@/components/trust/page-header";
import { Card } from "@/components/ui/skeleton";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "notificationSettings");

/** The client's own notification settings: this device, and what reaches the bell and the phone. */
export default async function PortalNotificationSettings() {
  await requirePermission("portal.view");
  const t = await getTranslations("notifications");
  return (
    <>
      <PageHeader title={t("prefsTitle")} subtitle={t("prefsHint")} />
      <Card className="mb-4">
        <EnablePush />
      </Card>
      <Card>
        <NotificationPrefs />
      </Card>
    </>
  );
}
