import { ChevronRight, Download } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { FieldPayslip } from "@/modules/payroll/components/field-payslip";
import { ownPayslip } from "@/modules/payroll/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "payslip");

export default async function FieldPayslipPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("payroll.viewOwnPayslip", LIST);
  const { id } = await params;
  const p = await ownPayslip(ctx, id);
  const t = await getTranslations("fieldPayslip");
  return (
    <div className="space-y-4">
      <Link
        href="/field/payslip"
        className="inline-flex min-h-11 items-center gap-1 text-sm text-ink-500 hover:underline"
      >
        <ChevronRight aria-hidden className="size-4 ltr:-scale-x-100" />
        {t("back")}
      </Link>
      <h1 className="font-display text-xl text-ink-900">{t("month", { month: p.month, year: p.year })}</h1>
      <FieldPayslip p={p} />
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
