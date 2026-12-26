import { getTranslations } from "next-intl/server";
import { SubNav } from "@/components/trust/sub-nav";
import { requirePermission } from "@/lib/auth/session";

/** المالية: invoices, payments, project positions, portal lock (finance.view: owner, manager, accountant). */
export default async function FinanceLayout({ children }: { children: React.ReactNode }) {
  await requirePermission("finance.view");
  const t = await getTranslations("financeTabs");
  return (
    <>
      <SubNav
        label={t("label")}
        items={[
          { href: "/finance/invoices", label: t("invoices") },
          { href: "/finance/payments", label: t("payments") },
          { href: "/finance/bills", label: t("bills") },
          { href: "/finance/contractor-payments", label: t("contractorPayments") },
          { href: "/finance/positions", label: t("positions") },
          { href: "/finance/locks", label: t("locks") },
        ]}
      />
      {children}
    </>
  );
}
