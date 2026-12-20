import { cookies } from "next/headers";
import { StaffShell } from "@/components/shells/staff-shell";
import { SIDEBAR_COOKIE } from "@/components/shells/staff-sidebar";
import { requireShell } from "@/lib/auth/session";
import { inboxCounts } from "@/modules/approvals/repo";

export const dynamic = "force-dynamic";

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireShell("staff");
  // one grouped count; it tells the manager and the owner there is work before they open the inbox
  const waiting = Object.values(await inboxCounts(ctx)).reduce((a, b) => a + b, 0);
  const collapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === "collapsed";
  return (
    <StaffShell
      user={{ name: ctx.name ?? "", role: ctx.role }}
      sidebarCollapsed={collapsed}
      badges={{ approvals: waiting }}
    >
      {children}
    </StaffShell>
  );
}
