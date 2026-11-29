import { CommandPalette } from "./command-palette";
import { NotificationBell } from "./notification-bell";
import { getTranslations } from "next-intl/server";
import { navFor } from "@/app/(staff)/_nav";
import type { Role } from "@/lib/auth/permissions";
import { StaffMobileNav, StaffSidebar } from "./staff-sidebar";
import { UserMenu } from "./user-menu";

/**
 * Desktop shell: sidebar on the start side, top bar (search, notifications, user menu), content max 1440.
 * Search opens with Ctrl+K (command palette); the bell polls the user's notifications.
 */
export async function StaffShell({
  user,
  sidebarCollapsed,
  children,
}: {
  user: { name: string; role: Role };
  sidebarCollapsed: boolean;
  children: React.ReactNode;
}) {
  const t = await getTranslations();
  const groups = navFor(user.role);
  return (
    <div className="flex min-h-dvh bg-canvas" data-shell="staff">
      <StaffSidebar groups={groups} collapsed={sidebarCollapsed} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-ink-200 bg-canvas/90 px-4 backdrop-blur md:px-8">
          <StaffMobileNav groups={groups} />
          <div className="sm:max-w-md sm:flex-1">
            <CommandPalette />
          </div>
          <div className="ms-auto flex items-center gap-1">
            <NotificationBell settingsHref="/notifications" />
            <UserMenu name={user.name} role={user.role} />
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 md:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
