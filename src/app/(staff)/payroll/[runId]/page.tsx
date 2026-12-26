import { Download, FileSpreadsheet } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { KpiCard } from "@/components/trust/kpi-card";
import { MoneyText } from "@/components/trust/money-text";
import { PageHeader } from "@/components/trust/page-header";
import { StatusChip } from "@/components/trust/status-chip";
import { Card } from "@/components/ui/skeleton";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { cairoDmy, cairoHm, dmy } from "@/lib/time";
import { Comments, Disputes, PayslipList, RUN_TONE, RunActions, RunSteps } from "@/modules/payroll/components/run";
import { runDetail } from "@/modules/payroll/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "payrollRun");

export default async function PayrollRunPage({
  params,
  searchParams,
}: {
  params: Promise<{ runId: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const ctx = await requirePermission("payroll.view");
  const { runId } = await params;
  const d = await runDetail(ctx, runId);
  const t = await getTranslations("payroll");
  const r = d.run;
  const frozen = ["OWNER_APPROVED", "DISPUTE_WINDOW", "LOCKED", "PAID"].includes(r.status);
  const locked = r.status === "LOCKED" || r.status === "PAID";
  const exportable = frozen;
  // a dispute notification opens here: the disputes come first
  const disputesFirst = (await searchParams).tab === "disputes";
  const disputes =
    frozen || d.disputes.length ? (
      <Disputes runId={r.id} disputes={d.disputes} canResolve={can(ctx, "payroll.prepare")} locked={locked} />
    ) : null;
  const canComment =
    !locked && (can(ctx, "payroll.prepare") || can(ctx, "payroll.reviewManager") || can(ctx, "payroll.approveOwner"));
  return (
    <div className="space-y-6">
      <PageHeader
        title={t("runTitle", { month: r.month, year: r.year })}
        subtitle={
          <>
            {t("employees", { n: d.payslips.length })} · {t("policyVersion", { n: r.policyVersion })}
            {r.revision ? ` · ${t("revision", { n: r.revision })}` : ""}
            {r.payoutDate
              ? ` · ${t(r.status === "PAID" ? "payoutDone" : "payoutPlanned", { date: dmy(r.payoutDate) })}`
              : ""}
          </>
        }
        actions={<StatusChip tone={RUN_TONE[r.status] ?? "neutral"}>{t(`statuses.${r.status}`)}</StatusChip>}
      />
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <RunSteps status={r.status} />
        <RunActions
          run={r}
          deletable={d.deletable}
          can={{
            prepare: can(ctx, "payroll.prepare"),
            manager: can(ctx, "payroll.reviewManager"),
            owner: can(ctx, "payroll.approveOwner"),
          }}
        />
      </Card>
      <div className="phone-pair gap-3 [--pair-min:9.25rem] sm:grid-cols-2 md:grid-cols-3 md:gap-4">
        {(
          [
            ["earnings", r.earnings],
            ["deductions", r.deductions],
            ["net", r.net],
          ] as const
        ).map(([k, v]) => (
          <KpiCard
            key={k}
            label={t(k)}
            value={<MoneyText value={v} />}
            tone={k === "net" ? "attention" : "default"}
            className={k === "net" ? "max-md:col-span-full" : undefined}
          />
        ))}
      </div>
      {r.status === "DISPUTE_WINDOW" && r.windowEndsAt ? (
        <p className="rounded-card bg-gold-50 p-4 text-sm text-ink-900" role="status">
          {new Date(r.windowEndsAt) > new Date()
            ? t.rich("windowEnds", {
                date: `${cairoDmy(r.windowEndsAt)} ${cairoHm(r.windowEndsAt)}`,
                b: (c) => <bdi dir="ltr">{c}</bdi>,
              })
            : t("windowOver")}{" "}
          · {t("frozenNote")}
        </p>
      ) : null}
      {disputesFirst ? disputes : null}
      <PayslipList runId={r.id} payslips={d.payslips} />
      {disputesFirst ? null : disputes}
      <Comments
        runId={r.id}
        comments={d.comments}
        canComment={canComment}
        canResolve={can(ctx, "payroll.prepare") && !locked}
      />
      {exportable ? (
        <section className="space-y-2" aria-labelledby="exp-h">
          <h2 id="exp-h" className="font-display text-lg text-ink-900">
            {t("exports")}
          </h2>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["summary", t("exportSummary")],
                ["bank", t("exportBank")],
                ["cash", t("exportCash")],
                ["journal", t("exportJournal")],
              ] as const
            ).map(([k, label]) => (
              <a
                key={k}
                href={`/api/payroll/${r.id}/export/${k}`}
                className="inline-flex min-h-11 items-center gap-2 rounded-control border border-ink-200 bg-surface px-4 text-sm text-ink-900 hover:bg-ink-100"
              >
                {k === "journal" || k === "summary" ? (
                  <FileSpreadsheet aria-hidden className="size-4" />
                ) : (
                  <Download aria-hidden className="size-4" />
                )}
                {label}
              </a>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
