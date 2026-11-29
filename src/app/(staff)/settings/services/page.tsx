import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { ServicesScreen } from "@/modules/quotations/components/services-screen";
import { listServices } from "@/modules/quotations/repo";

export const generateMetadata = titleFrom("services", "title");

export default async function ServicesPage() {
  const ctx = await requirePermission("quotation.manage");
  const t = await getTranslations("services");
  const services = await listServices(ctx, { includeArchived: true });
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <ServicesScreen services={services} canEdit={can(ctx, "service.manage")} />
    </>
  );
}
