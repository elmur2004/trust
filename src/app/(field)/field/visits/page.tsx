import { getTranslations } from "next-intl/server";
import { LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { FieldVisits } from "@/modules/crm/components/field-visits";

export const generateMetadata = titleFrom("crm", "myVisits");

export default async function FieldVisitsPage() {
  const ctx = await requirePermission("visit.viewOwn", LIST);
  const t = await getTranslations("crm");
  return (
    <div className="space-y-4">
      <h1 className="font-display text-xl text-ink-900">{t("myVisits")}</h1>
      <FieldVisits userId={ctx.userId} />
    </div>
  );
}
