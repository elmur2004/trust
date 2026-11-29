import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui/skeleton";
import { EmptyState } from "./empty-state";

/** Placeholder for pages whose module lands in a later roadmap phase. */
export async function ComingSoon({ phase, title }: { phase: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9; title?: string }) {
  const t = await getTranslations();
  return (
    <Card>
      <EmptyState
        title={title ?? t("common.comingSoon")}
        body={t("common.comingSoonBody", { phase: t(`phases.${phase}`) })}
      />
    </Card>
  );
}
