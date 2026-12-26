import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { Card } from "@/components/ui/skeleton";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { cairoDmy } from "@/lib/time";
import { PolicyEditor } from "@/modules/payroll/components/policy-editor";
import { DEFAULT_POLICY_RULES } from "@/modules/payroll/policy";
import { policyVersions } from "@/modules/payroll/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "payrollPolicy");

export default async function PolicyPage() {
  const ctx = await requirePermission("payroll.view");
  const t = await getTranslations("policy");
  const versions = await policyVersions(ctx);
  const current = versions[0];
  return (
    <div className="space-y-6">
      <PageHeader title={t("title")} subtitle={current ? t("current", { n: current.versionNo }) : t("none")} />
      <p className="text-sm text-ink-500">{t("hint")}</p>
      <PolicyEditor
        key={current?.id ?? "new"}
        rules={current?.rules ?? DEFAULT_POLICY_RULES}
        daysPerMonth={current?.daysPerMonth ?? 30}
        canEdit={can(ctx, "payroll.policy")}
      />
      {versions.length ? (
        <Card className="space-y-2">
          <h2 className="font-display text-lg text-ink-900">{t("history")}</h2>
          <ul className="divide-y divide-ink-100 text-sm">
            {versions.map((v) => (
              <li key={v.id} className="flex flex-wrap gap-2 py-2">
                <span className="font-medium text-ink-900">{t("version", { n: v.versionNo })}</span>
                <bdi dir="ltr" className="text-ink-500">
                  {cairoDmy(v.at)}
                </bdi>
                {v.note ? <span className="text-ink-700">· {v.note}</span> : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
