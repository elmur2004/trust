import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { todayCairo } from "@/lib/time";
import { OvertimeBoard } from "@/modules/payroll/components/overtime";
import { employeeOptions } from "@/modules/employees/repo";
import { overtimeQueue } from "@/modules/payroll/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "overtime");

export default async function OvertimePage() {
  const ctx = await requirePermission("payroll.view");
  const t = await getTranslations("overtime");
  const rows = await overtimeQueue(ctx);
  const employees = can(ctx, "overtime.request") ? await employeeOptions(ctx) : [];
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("hint")} />
      <OvertimeBoard
        rows={rows}
        employees={employees}
        canRequest={can(ctx, "overtime.request")}
        canDecide={can(ctx, "overtime.approve")}
        isOwner={ctx.role === "OWNER"}
        today={todayCairo()}
      />
    </>
  );
}
