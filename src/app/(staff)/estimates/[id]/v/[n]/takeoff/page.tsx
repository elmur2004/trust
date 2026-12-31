import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { TakeoffScreen } from "@/modules/estimates/components/takeoff-screen";
import { VersionHeader } from "@/modules/estimates/components/version-header";
import { getTakeoff, versionHead } from "@/modules/estimates/work-repo";

export const generateMetadata = titleFrom("estimates", "takeoff.title");

export default async function TakeoffPage({ params }: { params: Promise<{ id: string; n: string }> }) {
  const ctx = await requirePermission("estimate.view");
  const { id, n } = await params;
  const head = /^[1-9]\d{0,5}$/.test(n) ? await versionHead(ctx, id, Number(n)) : null;
  if (!head) notFound();
  const t = await getTranslations("estimates.takeoff");
  const data = await getTakeoff(ctx, head.versionId);
  return (
    <>
      <VersionHeader head={head} subtitle={t("subtitle")} />
      <TakeoffScreen data={data} linesHref={`/estimates/${id}/v/${n}`} isTemplate={head.isTemplate} />
    </>
  );
}
