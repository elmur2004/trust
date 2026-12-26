import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { PageHeader } from "@/components/trust/page-header";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { VisitsScreen } from "@/modules/crm/components/visits-screen";
import { staffOptions, visitsWeek } from "@/modules/crm/repo";

export const generateMetadata = titleFrom("crm", "visitsTitle");

const params = z.object({
  week: z.iso.date().optional().catch(undefined),
  engineer: z.string().min(1).max(64).optional().catch(undefined),
  visit: z.string().min(1).max(64).optional().catch(undefined),
});

export default async function VisitsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const ctx = await requirePermission("client.view");
  const t = await getTranslations("crm");
  const q = params.parse(await searchParams);
  const [data, staff] = await Promise.all([
    visitsWeek(ctx, { week: q.week, engineerId: q.engineer, visitId: q.visit }),
    staffOptions(ctx),
  ]);
  return (
    <>
      <PageHeader title={t("visitsTitle")} subtitle={t("visitsSubtitle")} />
      <VisitsScreen
        {...data}
        staff={staff.map((u) => ({ id: u.id, name: u.name }))}
        canManage={can(ctx, "client.manage")}
        openVisit={q.visit ?? null}
      />
    </>
  );
}
