import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { todayCairo } from "@/lib/time";
import { PurchasesScreen } from "@/modules/estimates/components/purchases-screen";
import { VersionHeader } from "@/modules/estimates/components/version-header";
import { getPurchases } from "@/modules/estimates/purchases/repo";
import { versionHead } from "@/modules/estimates/work-repo";

export const generateMetadata = titleFrom("estimates", "purchases.title");

export default async function PurchasesPage({ params }: { params: Promise<{ id: string; n: string }> }) {
  const ctx = await requirePermission("estimate.view");
  const { id, n } = await params;
  const head = /^[1-9]\d{0,5}$/.test(n) ? await versionHead(ctx, id, Number(n)) : null;
  if (!head || head.isTemplate) notFound();
  const t = await getTranslations("estimates.purchases");
  const data = await getPurchases(ctx, { estimateId: id, versionId: head.versionId });
  return (
    <>
      <VersionHeader head={head} subtitle={t("subtitle")} />
      <PurchasesScreen
        data={data}
        estimateId={id}
        clientId={head.clientId}
        frozen={head.status !== "DRAFT"}
        today={todayCairo()}
      />
    </>
  );
}
