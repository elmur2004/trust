import { StaffShell } from "@/components/shells/staff-shell";
import { roleAllows } from "@/lib/auth/permissions";
import { requireShell } from "@/lib/auth/session";
import { navBadges } from "./_badges";

export const dynamic = "force-dynamic";

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireShell("staff");
  return (
    <StaffShell
      user={{
        name: ctx.name ?? "",
        role: ctx.role,
        // the owner has no payslip permission, so no menu item even with an employee file
        payslipHref: ctx.employeeId && roleAllows(ctx.role, "payroll.viewOwnPayslip") ? "/hr/my-payslip" : null,
      }}
      badges={await navBadges(ctx)}
    >
      {children}
    </StaffShell>
  );
}
