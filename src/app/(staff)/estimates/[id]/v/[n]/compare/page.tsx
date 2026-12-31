import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { CompareScreen } from "@/modules/estimates/components/compare-screen";
import { VersionHeader } from "@/modules/estimates/components/version-header";
import { getComparison, versionHead } from "@/modules/estimates/work-repo";

export const generateMetadata = titleFrom("estimates", "compare.title");

export default async function ComparePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; n: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const ctx = await requirePermission("estimate.view");
  const { id, n } = await params;
  const head = /^[1-9]\d{0,5}$/.test(n) ? await versionHead(ctx, id, Number(n)) : null;
  if (!head || head.isTemplate) notFound();
  const t = await getTranslations("estimates.compare");
  const others = head.versions.map((v) => v.versionNo).filter((v) => v !== head.versionNo);
  const asked = Number((await searchParams).from);
  // the version before this one, unless another was asked for
  const from = others.includes(asked) ? asked : (others.filter((v) => v < head.versionNo).at(-1) ?? others[0]);
  return (
    <>
      <VersionHeader head={head} subtitle={t("subtitle")} />
      <CompareScreen
        data={from ? await getComparison(ctx, { estimateId: id, from, to: head.versionNo }) : null}
        from={from ?? null}
        others={others}
      />
    </>
  );
}
