import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { MoneyText } from "@/components/trust/money-text";
import { PageHeader } from "@/components/trust/page-header";
import { Card } from "@/components/ui/skeleton";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { cairoDmy } from "@/lib/time";
import { CustodySheet } from "@/modules/custody/components/staff-custody";
import { custodyAccountSheet } from "@/modules/custody/repo";

export default async function CustodyAccountPage({ params }: { params: Promise<{ employeeId: string }> }) {
  const ctx = await requirePermission("custody.view");
  const { employeeId } = await params;
  const s = await custodyAccountSheet(ctx, employeeId);
  const t = await getTranslations("custody");
  return (
    <>
      <PageHeader
        title={s.employee.fullName}
        subtitle={
          <Link href="/custody" className="hover:underline">
            {t("title")}
          </Link>
        }
      />
      <CustodySheet
        employeeId={employeeId}
        balance={s.balance}
        pending={s.pending}
        history={s.history}
        canSettle={can(ctx, "custody.settle")}
      />
      {s.settlements.length ? (
        <Card className="mt-6 space-y-2 overflow-x-auto">
          <h2 className="font-display text-lg text-ink-900">{t("settlements")}</h2>
          <table className="w-full text-sm">
            <caption className="sr-only">{t("settlements")}</caption>
            <thead>
              <tr className="text-ink-500">
                <th className="py-2 text-start font-medium">{t("date")}</th>
                <th className="py-2 text-end font-medium">{t("opening")}</th>
                <th className="py-2 text-end font-medium">{t("advances")}</th>
                <th className="py-2 text-end font-medium">{t("spends")}</th>
                <th className="py-2 text-end font-medium">{t("returns")}</th>
                <th className="py-2 text-end font-medium">{t("closing")}</th>
              </tr>
            </thead>
            <tbody>
              {s.settlements.map((x) => (
                <tr key={x.id} className="border-t border-ink-100">
                  <td className="py-2">
                    <bdi dir="ltr">{cairoDmy(x.at)}</bdi>
                  </td>
                  {[x.opening, x.advances, x.spends, x.returns, x.closing].map((v, k) => (
                    <td key={k} className="py-2 text-end">
                      <MoneyText value={v} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : null}
    </>
  );
}
