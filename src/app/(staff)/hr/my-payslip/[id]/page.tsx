import { ChevronRight, Download } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { FieldPayslip } from "@/modules/payroll/components/field-payslip";
import { ownPayslip } from "@/modules/payroll/repo";

export const generateMetadata = titleFrom("titles", "payslip");

export default async function MyPayslip({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("payroll.viewOwnPayslip", LIST);
  const { id } = await params;
  const p = await ownPayslip(ctx, id);
  const t = await getTranslations("fieldPayslip");
  return (
    <div className="max-w-2xl space-y-4">
      <Link
        href="/hr/my-payslip"
        className="inline-flex min-h-11 items-center gap-1 text-sm text-ink-500 hover:underline"
      >
        <ChevronRight aria-hidden className="size-4 ltr:-scale-x-100" />
        {t("back")}
      </Link>
      <PageHeader title={t("month", { month: p.month, year: p.year })} />
      <FieldPayslip p={p} office />
      <a
        href={`/api/pdf/payslip/${p.id}`}
        target="_blank"
        rel="noreferrer"
        className="flex min-h-12 items-center justify-center gap-2 rounded-control border border-ink-200 bg-surface text-ink-900 hover:bg-ink-100"
      >
        <Download aria-hidden className="size-4" />
        {t("pdf")}
      </a>
    </div>
  );
}
