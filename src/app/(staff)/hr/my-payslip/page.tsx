import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/trust/empty-state";
import { MoneyText } from "@/components/trust/money-text";
import { PageHeader } from "@/components/trust/page-header";
import { StatusChip } from "@/components/trust/status-chip";
import { Card } from "@/components/ui/skeleton";
import { LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { ownPayslips } from "@/modules/payroll/repo";

export const generateMetadata = titleFrom("fieldPayslip", "mine");

/** An office employee's own payslips (the field app has /field/payslip). */
export default async function MyPayslips() {
  const ctx = await requirePermission("payroll.viewOwnPayslip", LIST);
  const t = await getTranslations("fieldPayslip");
  const rows = await ownPayslips(ctx);
  return (
    <div className="max-w-2xl space-y-4">
      <PageHeader title={t("mine")} />
      <Card className="overflow-clip p-0 md:p-0">
        {rows.length === 0 ? <EmptyState title={ctx.employeeId ? t("empty") : t("noFile")} /> : null}
        <ul className="divide-y divide-ink-100">
          {rows.map((p) => (
            <li key={p.id}>
              <Link
                href={`/hr/my-payslip/${p.id}`}
                className="flex min-h-16 items-center gap-3 px-4 py-2 hover:bg-ink-100"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-ink-900">{t("month", { month: p.month, year: p.year })}</span>
                  <span className="block text-sm text-ink-500">
                    {t("net")}: <MoneyText value={p.net} />
                  </span>
                </span>
                <StatusChip tone={p.status === "DISPUTE_WINDOW" ? "gold" : "success"}>
                  {t(`statuses.${p.status}`)}
                </StatusChip>
                {p.pendingDisputes ? <StatusChip tone="warning">{t("disputePending")}</StatusChip> : null}
                <ChevronLeft className="size-4 text-ink-400 ltr:-scale-x-100" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
