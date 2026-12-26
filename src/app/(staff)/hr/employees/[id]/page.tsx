import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DateText } from "@/components/trust/date-text";
import { MoneyText } from "@/components/trust/money-text";
import { PageHeader } from "@/components/trust/page-header";
import { StatusChip } from "@/components/trust/status-chip";
import { Card } from "@/components/ui/skeleton";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { dmy, todayCairo } from "@/lib/time";
import { DevicesCard } from "@/modules/attendance/components/devices-card";
import { LeaveCard } from "@/modules/attendance/components/leave-card";
import { NumbersCard } from "@/modules/attendance/components/numbers-card";
import { employeeDevices, employeeLeaves, employeeNumbers } from "@/modules/attendance/repo";
import {
  AddSalaryButton,
  CloseAccountButton,
  EmployeeProfileForm,
  SalaryList,
} from "@/modules/employees/components/employee-forms";
import { employeeProfile, linkableUsers } from "@/modules/employees/repo";
import { isOfficeRole } from "@/modules/employees/roles";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "employee");

export default async function EmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("employee.view");
  const { id } = await params;
  const p = await employeeProfile(ctx, id);
  const t = await getTranslations("employees");
  const tr = await getTranslations("roles");
  const tp = await getTranslations("payroll");
  const to = await getTranslations("overtime");
  // nobody edits their own file except the owner (the service refuses it too)
  const canEdit = can(ctx, "employee.manage") && (!p.own || ctx.role === "OWNER");
  const accounts = canEdit ? await linkableUsers(ctx, p.form.userId || null) : [];
  const canSalary = canEdit && (!p.own || ctx.role === "OWNER");
  // leave and phones: read with attendance.view, written with attendance.manage, never one's own (except the owner)
  const attendance = can(ctx, "attendance.view")
    ? {
        leaves: await employeeLeaves(ctx, p.id),
        devices: await employeeDevices(ctx, p.id),
        numbers: await employeeNumbers(ctx, p.id),
      }
    : null;
  const canAttendance = can(ctx, "attendance.manage") && (!p.own || ctx.role === "OWNER");
  return (
    <div className="space-y-6">
      <Link
        href="/hr/employees"
        className="inline-flex min-h-11 items-center gap-1 text-sm text-ink-500 hover:underline"
      >
        <ChevronRight aria-hidden className="size-4 ltr:-scale-x-100" />
        {t("title")}
      </Link>
      <PageHeader
        title={p.form.fullName}
        subtitle={
          <>
            <bdi dir="ltr">{p.code}</bdi> · {t("hireDate")} <DateText value={p.hireDate} />
            {" · "}
            {p.account ? (
              <>
                {tr(p.account.role)} · <bdi dir="ltr">{p.account.username}</bdi>
              </>
            ) : (
              t("noAccount")
            )}
          </>
        }
      />
      {p.account?.offerDeactivate ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-gold-50 p-4" role="status">
          <p className="text-sm text-ink-900">{t("leftOpen")}</p>
          {p.account.canClose ? (
            <CloseAccountButton userId={p.account.userId} name={p.form.fullName} />
          ) : (
            <p className="text-sm text-ink-700">
              {t(isOfficeRole(p.account.role) ? "closeByOwner" : "closeByManager")}
            </p>
          )}
        </div>
      ) : null}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] xl:gap-6">
        <Card className="space-y-4">
          <h2 className="font-display text-lg text-ink-900">{t("profile")}</h2>
          <EmployeeProfileForm p={p} canEdit={canEdit} accounts={accounts} />
        </Card>
        <div className="space-y-4 xl:space-y-6">
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg text-ink-900">{t("salaryHistory")}</h2>
              {canSalary ? <AddSalaryButton employeeId={p.id} today={todayCairo()} /> : null}
            </div>
            <SalaryList salaries={p.salaries} canVoid={canSalary} />
          </Card>
          {attendance ? (
            <>
              <LeaveCard employeeId={p.id} leaves={attendance.leaves} canManage={canAttendance} today={todayCairo()} />
              <NumbersCard employeeId={p.id} numbers={attendance.numbers} canManage={canAttendance} />
              <DevicesCard
                devices={attendance.devices}
                canManage={can(ctx, "attendance.manage")}
                canApprove={canAttendance}
              />
            </>
          ) : null}
          <Card className="space-y-2">
            <h2 className="font-display text-lg text-ink-900">{t("payslips")}</h2>
            {p.payslips.length === 0 ? <p className="text-sm text-ink-500">{t("noPayslips")}</p> : null}
            <ul className="divide-y divide-ink-100">
              {p.payslips.map((x) => (
                <li key={x.id}>
                  <Link
                    href={`/payroll/${x.runId}/payslips/${x.id}`}
                    className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2 hover:underline"
                  >
                    <span className="text-sm">{tp("runTitle", { month: x.month, year: x.year })}</span>
                    <span className="flex items-center gap-2">
                      <StatusChip tone="neutral">{tp(`statuses.${x.status}`)}</StatusChip>
                      <MoneyText value={x.net} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="space-y-2">
            <h2 className="font-display text-lg text-ink-900">{t("overtime")}</h2>
            {p.overtime.length === 0 ? <p className="text-sm text-ink-500">{t("noOvertime")}</p> : null}
            <ul className="divide-y divide-ink-100">
              {p.overtime.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="min-w-0">
                    <bdi dir="ltr">{dmy(o.workDate)}</bdi> · <bdi dir="ltr">{o.minutes}</bdi> {to("minutes")}
                    <span className="block text-ink-500">{o.reason}</span>
                  </span>
                  <StatusChip
                    tone={o.status === "APPROVED" ? "success" : o.status === "PENDING" ? "warning" : "neutral"}
                  >
                    {to(`statuses.${o.status}`)}
                  </StatusChip>
                </li>
              ))}
            </ul>
            <Link
              href="/payroll/overtime"
              className="inline-flex min-h-11 items-center text-sm underline underline-offset-4"
            >
              {t("overtime")}
            </Link>
          </Card>
          {p.custody ? (
            <Card>
              <p className="text-sm text-ink-500">{t("custody")}</p>
              <p className="font-display text-xl">
                <MoneyText value={p.custody} />
              </p>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
