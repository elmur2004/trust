import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/trust/empty-state";
import { MoneyText } from "@/components/trust/money-text";
import { PageHeader } from "@/components/trust/page-header";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Card } from "@/components/ui/skeleton";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { titleFrom } from "@/lib/i18n/metadata";
import { todayCairo } from "@/lib/time";
import { NewEmployeeButton } from "@/modules/employees/components/employee-forms";
import { linkableUsers, listEmployees } from "@/modules/employees/repo";

export const generateMetadata = titleFrom("employees", "title");

export default async function EmployeesPage() {
  const ctx = await requirePermission("employee.view");
  const t = await getTranslations("employees");
  const tr = await getTranslations("roles");
  const rows = await listEmployees(ctx);
  const schedules = await db.workSchedule.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  const accounts = can(ctx, "employee.manage") ? await linkableUsers(ctx) : [];
  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("hint")}
        actions={
          can(ctx, "employee.manage") ? (
            <NewEmployeeButton schedules={schedules} accounts={accounts} today={todayCairo()} />
          ) : null
        }
      />
      <Card className="overflow-x-auto p-0 md:p-0">
        {rows.length === 0 ? (
          <EmptyState title={t("empty")} />
        ) : (
          <Table caption={t("title")}>
            <THead>
              <tr>
                <Th>{t("name")}</Th>
                <Th>{t("jobTitle")}</Th>
                <Th>{t("schedule")}</Th>
                <Th numeric>{t("salary")}</Th>
                <Th>
                  <span className="sr-only">{t("active")}</span>
                </Th>
              </tr>
            </THead>
            <TBody>
              {rows.map((e) => (
                <Tr key={e.id}>
                  <Td>
                    <Link href={`/hr/employees/${e.id}`} className="font-medium text-ink-900 hover:underline">
                      {e.name}
                    </Link>
                    <span className="block text-xs text-ink-500">
                      <bdi dir="ltr">{e.code}</bdi>
                      {e.role ? ` · ${tr(e.role)}` : ` · ${t("noAccount")}`}
                    </span>
                  </Td>
                  <Td>{e.jobTitle ?? "—"}</Td>
                  <Td>{e.schedule ?? t("noSchedule")}</Td>
                  <Td numeric>
                    {e.base ? <MoneyText value={e.base} /> : <span className="text-ink-500">{t("noSalary")}</span>}
                  </Td>
                  <Td>
                    <StatusChip tone={e.active ? "success" : "neutral"}>
                      {e.active ? t("active") : t("left")}
                    </StatusChip>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
