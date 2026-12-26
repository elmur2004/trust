import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { Card } from "@/components/ui/skeleton";
import { can } from "@/lib/auth/permissions";
import { requireCtx } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { SettingsForm } from "@/modules/settings/components/settings-form";
import { SETTING_GROUP_KEYS, type SettingGroup } from "@/modules/settings/groups";
import { settingsGroup } from "@/modules/settings/service";

export async function generateMetadata({ params }: { params: Promise<{ group: string }> }) {
  const { group } = await params;
  const t = await getTranslations("settings");
  const name = group === "notifications" ? "notificationDefaults" : group;
  return { title: (SETTING_GROUP_KEYS as string[]).includes(group) ? t(`groups.${name}`) : t("title") };
}

/** /settings/company | estimates | attendance | finance — money keys are editable with settings.money only. */
export default async function SettingsGroupPage({ params }: { params: Promise<{ group: string }> }) {
  const ctx = await requireCtx();
  if (!can(ctx, "settings.manage") && !can(ctx, "settings.money")) redirect("/no-access");
  const { group } = await params;
  if (!(SETTING_GROUP_KEYS as string[]).includes(group)) notFound();
  const t = await getTranslations("settings");
  const rows = await settingsGroup(db, ctx, group as SettingGroup);
  return (
    <div className="space-y-4">
      <Link href="/settings" className="inline-flex min-h-11 items-center gap-1 text-sm text-ink-500 hover:underline">
        <ChevronRight aria-hidden className="size-4 ltr:-scale-x-100" />
        {t("title")}
      </Link>
      <PageHeader
        title={t(`groups.${group === "notifications" ? "notificationDefaults" : group}`)}
        subtitle={t(`groupHints.${group}`)}
      />
      <Card>
        <SettingsForm group={group} rows={rows.map((r) => ({ ...r, value: r.value as unknown }))} />
      </Card>
    </div>
  );
}
