import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { titleFrom } from "@/lib/i18n/metadata";
import { todayCairo } from "@/lib/time";
import { LockBoard } from "@/modules/finance/components/locks";
import { lockBoard } from "@/modules/finance/repo";
import { getSetting } from "@/modules/settings/service";

export const generateMetadata = titleFrom("locks", "title");

/** Suggestions from the rules (never automatic) and the portals locked now. */
export default async function LocksPage() {
  const ctx = await requirePermission("finance.view");
  const t = await getTranslations("locks");
  const b = await lockBoard(ctx);
  const overrideMaxDays = Number(await getSetting(db, "finance.lock.overrideMaxDays"));
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <LockBoard
        suggestions={b.suggestions}
        locks={b.locks}
        canLock={can(ctx, "portal.lock")}
        today={todayCairo()}
        overrideMaxDays={overrideMaxDays}
      />
    </>
  );
}
