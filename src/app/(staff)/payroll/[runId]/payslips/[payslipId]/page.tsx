import { ChevronRight, Download } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { StatusChip } from "@/components/trust/status-chip";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { PayslipLines } from "@/modules/payroll/components/payslip";
import { Comments } from "@/modules/payroll/components/run";
import { payslipDetail } from "@/modules/payroll/repo";

export default async function PayslipPage({ params }: { params: Promise<{ runId: string; payslipId: string }> }) {
  const ctx = await requirePermission("payroll.view");
  const { payslipId } = await params;
  const p = await payslipDetail(ctx, payslipId);
  const t = await getTranslations("payroll");
  const locked = p.run.status === "LOCKED" || p.run.status === "PAID";
  const editable = can(ctx, "payroll.prepare") && p.run.status === "COMPUTED" && (!p.own || ctx.role === "OWNER");
  return (
    <div className="space-y-6">
      <Link
        href={`/payroll/${p.run.id}`}
        className="inline-flex min-h-11 items-center gap-1 text-sm text-ink-500 hover:underline"
      >
        <ChevronRight aria-hidden className="size-4 ltr:-scale-x-100" />
        {t("back")} · {t("runTitle", { month: p.run.month, year: p.run.year })}
      </Link>
      <PageHeader
        title={p.name}
        subtitle={
          <>
            <bdi dir="ltr">{p.code}</bdi>
            {p.jobTitle ? ` · ${p.jobTitle}` : ""}
          </>
        }
        actions={
          <>
            {p.anomalies.map((a) => (
              <StatusChip key={a} tone={a === "NEGATIVE_NET" || a === "OPEN_EXCEPTIONS" ? "danger" : "warning"}>
                {t(`anomalies.${a}`)}
              </StatusChip>
            ))}
            {p.adjusted ? <StatusChip tone="gold">{t("adjusted")}</StatusChip> : null}
            {p.run.status !== "DRAFT" ? (
              <a
                href={`/api/pdf/payslip/${p.id}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center gap-2 rounded-control border border-ink-200 bg-surface px-4 text-sm text-ink-900 hover:bg-ink-100"
              >
                <Download aria-hidden className="size-4" />
                {t("pdf")}
              </a>
            ) : null}
          </>
        }
      />
      <PayslipLines p={p} editable={editable} />
      <Comments
        runId={p.run.id}
        payslipId={p.id}
        comments={p.comments}
        canComment={
          !locked &&
          (can(ctx, "payroll.prepare") || can(ctx, "payroll.reviewManager") || can(ctx, "payroll.approveOwner"))
        }
        canResolve={can(ctx, "payroll.prepare") && !locked}
      />
    </div>
  );
}
