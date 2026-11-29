import { cookies } from "next/headers";
import { StaffShell } from "@/components/shells/staff-shell";
import { SIDEBAR_COOKIE } from "@/components/shells/staff-sidebar";
import { requireShell } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireShell("staff");
  const collapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === "collapsed";
  return (
    <StaffShell user={{ name: ctx.name ?? "", role: ctx.role }} sidebarCollapsed={collapsed}>
      {children}
    </StaffShell>
  );
}
