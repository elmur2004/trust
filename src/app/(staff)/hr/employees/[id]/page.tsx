import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DateText } from "@/components/trust/date-text";
import { MoneyText } from "@/components/trust/money-text";
import { PageHeader } from "@/components/trust/page-header";
import { SumList, SumRow } from "@/components/trust/sum-list";
import { Card } from "@/components/ui/skeleton";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { todayCairo } from "@/lib/time";
import { AddSalaryButton, EmployeeProfileForm } from "@/modules/employees/components/employee-forms";
import { employeeProfile, linkableUsers } from "@/modules/employees/repo";

export default async function EmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("employee.view");
  const { id } = await params;
  const p = await employeeProfile(ctx, id);
  const t = await getTranslations("employees");
  const tr = await getTranslations("roles");
  // nobody edits their own file except the owner (the service refuses it too)
  const canEdit = can(ctx, "employee.manage") && (!p.own || ctx.role === "OWNER");
  const accounts = canEdit ? await linkableUsers(ctx, p.form.userId || null) : [];
  const canSalary = canEdit && (!p.own || ctx.role === "OWNER");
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
            {p.salaries.length === 0 ? <p className="text-sm text-ink-500">{t("noSalary")}</p> : null}
            <ul className="divide-y divide-ink-100">
              {p.salaries.map((s) => (
                <li key={s.id} className="py-3">
                  <p className="mb-1.5 text-sm text-ink-500">
                    {t("effectiveFrom")} <DateText value={s.from} />
                    {s.note ? ` · ${s.note}` : ""}
                  </p>
                  <SumList className="gap-y-1">
                    <SumRow label={t("base")} strong>
                      <MoneyText value={s.base} />
                    </SumRow>
                    <SumRow label={t("allowances")}>
                      <MoneyText value={s.allowances} />
                    </SumRow>
                  </SumList>
                </li>
              ))}
            </ul>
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
