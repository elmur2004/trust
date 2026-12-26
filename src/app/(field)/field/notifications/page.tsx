import { getTranslations } from "next-intl/server";
import { NotificationPrefs } from "@/components/shells/notification-prefs";
import { Card } from "@/components/ui/skeleton";
import { FieldPush } from "@/field/field-push";
import { requireCtx } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "notificationSettings");

export default async function FieldNotificationSettings() {
  await requireCtx();
  const t = await getTranslations("notifications");
  return (
    <div className="space-y-4">
      <h1 className="font-display text-xl text-ink-900">{t("prefsTitle")}</h1>
      <p className="text-sm text-ink-500">{t("prefsHint")}</p>
      <Card>
        <FieldPush />
      </Card>
      <Card>
        <NotificationPrefs />
      </Card>
    </div>
  );
}
