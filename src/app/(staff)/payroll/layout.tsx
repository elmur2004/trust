import { getTranslations } from "next-intl/server";
import { SubNav } from "@/components/trust/sub-nav";
import { requirePermission } from "@/lib/auth/session";

/** المرتبات: monthly runs, overtime, the policy (payroll.view: owner, manager, accountant). */
export default async function PayrollLayout({ children }: { children: React.ReactNode }) {
  await requirePermission("payroll.view");
  const t = await getTranslations("payroll.tabs");
  return (
    <>
      <SubNav
        label={t("runs")}
        items={[
          { href: "/payroll", label: t("runs"), exact: true },
          { href: "/payroll/overtime", label: t("overtime") },
          { href: "/payroll/policy", label: t("policy") },
        ]}
      />
      {children}
    </>
  );
}
