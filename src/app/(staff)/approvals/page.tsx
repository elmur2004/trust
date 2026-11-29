import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { ApprovalsInbox } from "@/modules/approvals/components/inbox";
import { listInbox } from "@/modules/approvals/repo";

export const generateMetadata = titleFrom("approvals", "title");

export default async function ApprovalsPage() {
  const ctx = await requirePermission("approvals.view");
  const t = await getTranslations("approvals");
  const items = await listInbox(ctx);
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle", { n: items.filter((i) => i.canDecide).length })} />
      <ApprovalsInbox items={items} />
    </>
  );
}
