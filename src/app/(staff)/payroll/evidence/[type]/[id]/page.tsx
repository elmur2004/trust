import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { MoneyText } from "@/components/trust/money-text";
import { PageHeader } from "@/components/trust/page-header";
import { SumList, SumRow } from "@/components/trust/sum-list";
import { Card } from "@/components/ui/skeleton";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { cairoHm, dmy } from "@/lib/time";
import { EVIDENCE_TYPES, evidenceDetail, type EvidenceType } from "@/modules/payroll/repo";

const link = "inline-flex min-h-11 items-center text-sm underline underline-offset-4";
const hm = (v: string | null) => (v ? <bdi dir="ltr">{cairoHm(v)}</bdi> : "—");

export const generateMetadata = titleFrom("titles", "evidence");

/** The source of a payslip line, read-only (the attendance day, the request, the leave or the adjustment). */
export default async function EvidencePage({ params }: { params: Promise<{ type: string; id: string }> }) {
  const ctx = await requirePermission("payroll.view");
  const { type, id } = await params;
  if (!(EVIDENCE_TYPES as readonly string[]).includes(type)) notFound();
  const e = await evidenceDetail(ctx, type as EvidenceType, id);
  const t = await getTranslations("payroll.source");
  const ta = await getTranslations("attendance");
  const to = await getTranslations("overtime");
  return (
    <div className="max-w-2xl space-y-4">
      <PageHeader title={t("title")} subtitle={e.employee.fullName} />
      {e.type === "day" ? (
        <Card className="space-y-3">
          <SumList>
            <SumRow label={t("day")}>
              <bdi dir="ltr">{dmy(e.workDate)}</bdi>
            </SumRow>
            {e.exception ? (
              <SumRow label={t("exception")}>
                {ta(`kinds.${e.exception.kind}`)} · {ta(`exceptions.statuses.${e.exception.status}`)}
              </SumRow>
            ) : null}
            {e.exception?.note ? <SumRow label={t("note")}>{e.exception.note}</SumRow> : null}
            {e.day.day ? (
              <>
                <SumRow label={t("status")}>{ta(`dayStatus.${e.day.day.status}`)}</SumRow>
                <SumRow label={t("in")}>{hm(e.day.day.firstIn)}</SumRow>
                <SumRow label={t("out")}>{hm(e.day.day.lastOut)}</SumRow>
                <SumRow label={t("late")}>
                  <bdi dir="ltr">{e.day.day.lateMinutes}</bdi>
                </SumRow>
                <SumRow label={t("early")}>
                  <bdi dir="ltr">{e.day.day.earlyLeaveMinutes}</bdi>
                </SumRow>
              </>
            ) : null}
          </SumList>
          {!e.day.day ? <p className="text-sm text-ink-500">{t("noDay")}</p> : null}
          {e.day.manual ? (
            <p className="rounded-2xl bg-gold-50 p-3 text-sm">
              {t("manual", { name: e.day.manual.by, reason: e.day.manual.reason })}
            </p>
          ) : null}
          {e.day.sessions.length ? (
            <div>
              <h2 className="text-sm font-medium">{t("sessions")}</h2>
              <ul className="text-sm text-ink-700">
                {e.day.sessions.map((s) => (
                  <li key={s.id}>
                    {s.site}: {hm(s.in)} – {hm(s.out)}
                    {s.autoClosed ? ` · ${t("autoClosed")}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {e.day.punches.length ? (
            <p className="text-sm text-ink-700">
              {t("punches")}: <bdi dir="ltr">{e.day.punches.map((x) => cairoHm(x.at)).join(" · ")}</bdi>
            </p>
          ) : null}
          <Link href={`/attendance/sheet?month=${e.workDate.slice(0, 7)}`} className={link}>
            {t("monthSheet")}
          </Link>
        </Card>
      ) : null}
      {e.type === "overtime" ? (
        <Card className="space-y-3">
          <SumList>
            <SumRow label={t("day")}>
              <bdi dir="ltr">{dmy(e.workDate)}</bdi>
            </SumRow>
            <SumRow label={t("minutes")}>
              <bdi dir="ltr">{e.minutes}</bdi>
            </SumRow>
            {e.measured === null ? null : (
              <SumRow label={t("measured")}>
                <bdi dir="ltr">{e.measured}</bdi>
              </SumRow>
            )}
            <SumRow label={t("status")}>{to(`statuses.${e.status}`)}</SumRow>
            <SumRow label={t("reason")}>{e.reason}</SumRow>
            {e.decisionNote ? <SumRow label={t("note")}>{e.decisionNote}</SumRow> : null}
          </SumList>
          <Link href="/payroll/overtime" className={link}>
            {t("overtimeList")}
          </Link>
        </Card>
      ) : null}
      {e.type === "leave" ? (
        <Card>
          <SumList>
            <SumRow label={t("type")}>{ta(`leaveTypes.${e.leaveType}`)}</SumRow>
            <SumRow label={t("period")}>
              <bdi dir="ltr">
                {dmy(e.from)} – {dmy(e.to)}
              </bdi>
            </SumRow>
            {e.note ? <SumRow label={t("note")}>{e.note}</SumRow> : null}
          </SumList>
        </Card>
      ) : null}
      {e.type === "adjustment" ? (
        <Card className="space-y-3">
          <SumList>
            <SumRow label={t("amount")}>
              <MoneyText value={e.amount} />
            </SumRow>
            <SumRow label={t("reason")}>{e.reason}</SumRow>
            {e.dispute ? (
              <SumRow label={t("dispute")}>
                {e.dispute.reason}
                {e.dispute.resolution ? ` — ${e.dispute.resolution}` : ""}
              </SumRow>
            ) : null}
          </SumList>
          <Link
            href={e.dispute ? `/payroll/${e.run.id}/payslips/${e.dispute.payslipId}` : `/payroll/${e.run.id}`}
            className={link}
          >
            {t("sourceRun", { month: e.run.month, year: e.run.year })}
          </Link>
        </Card>
      ) : null}
      <p>
        <Link href={`/hr/employees/${e.employee.id}`} className={link}>
          {t("employeeFile")}
        </Link>
      </p>
    </div>
  );
}
