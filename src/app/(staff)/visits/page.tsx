import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { VisitsScreen } from "@/modules/crm/components/visits-screen";
import { listVisits } from "@/modules/crm/repo";

export const generateMetadata = titleFrom("crm", "visitsTitle");

export default async function VisitsPage() {
  const ctx = await requirePermission("client.view");
  const t = await getTranslations("crm");
  const visits = await listVisits(ctx, { pastDays: 7, futureDays: 21 });
  return (
    <>
      <PageHeader title={t("visitsTitle")} subtitle={t("visitsSubtitle")} />
      <VisitsScreen visits={visits} />
    </>
  );
}
