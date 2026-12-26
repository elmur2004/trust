import { PushRuntime } from "@/components/push/push-runtime";
import { quickActions } from "@/modules/search/actions-list";
import { CommandPalette } from "./command-palette";
import { QuickNewMenu } from "./quick-new-menu";
import { NotificationBell } from "./notification-bell";
import { getTranslations } from "next-intl/server";
import { navFor } from "@/app/(staff)/_nav";
import type { Role } from "@/lib/auth/permissions";
import { StaffMobileNav, StaffSidebar, type NavBadges } from "./staff-sidebar";
import { UserMenu } from "./user-menu";

/**
 * Desktop shell: sidebar on the start side, top bar (search, notifications, user menu), content max 1440.
 * Search opens with Ctrl+K (command palette: pages and records); the bell polls the user's notifications.
 */
export async function StaffShell({
  user,
  sidebarCollapsed,
  badges,
  children,
}: {
  user: { name: string; role: Role; payslipHref?: string | null };
  sidebarCollapsed: boolean;
  /** Work waiting for this user, by nav key. */
  badges?: NavBadges;
  children: React.ReactNode;
}) {
  const t = await getTranslations();
  const groups = navFor(user.role);
  const pages = groups.flatMap((g) =>
    g.items.filter((i) => i.ready).map((i) => ({ key: i.key, href: i.href, label: t(`nav.${i.key}`) })),
  );
  const actions = quickActions(user.role).map((a) => ({ ...a, label: t(`search.actions.${a.key}`) }));
  return (
    <div className="flex min-h-dvh bg-canvas" data-shell="staff">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-3 focus:z-50 focus:rounded-control focus:bg-ink-950 focus:px-4 focus:py-2 focus:text-sm focus:text-cream"
      >
        {t("shell.skipToContent")}
      </a>
      <StaffSidebar groups={groups} badges={badges} collapsed={sidebarCollapsed} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-16 flex-wrap items-center gap-x-3 border-b border-ink-200 bg-canvas/90 px-4 backdrop-blur md:px-8">
          <StaffMobileNav groups={groups} badges={badges} />
          <div className="sm:max-w-md sm:flex-1">
            <CommandPalette pages={pages} actions={actions} />
          </div>
          <div className="ms-auto flex items-center gap-1">
            <QuickNewMenu role={user.role} />
            <NotificationBell settingsHref="/notifications" />
            <UserMenu name={user.name} role={user.role} payslipHref={user.payslipHref} />
          </div>
        </header>
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 focus:outline-none md:px-8"
        >
          {children}
        </main>
        <PushRuntime />
      </div>
    </div>
  );
}
