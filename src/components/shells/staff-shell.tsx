import { getTranslations } from "next-intl/server";
import { appsFor, type NavBadges } from "@/app/(staff)/_nav";
import { PushRuntime } from "@/components/push/push-runtime";
import type { Role } from "@/lib/auth/permissions";
import { homeFor } from "@/lib/auth/routing";
import { quickActions } from "@/modules/search/actions-list";
import { AppBar } from "./app-bar";
import { CommandPalette } from "./command-palette";
import { NotificationBell } from "./notification-bell";
import { QuickNewMenu } from "./quick-new-menu";
import { UserMenu } from "./user-menu";

/**
 * Office shell: no side menu. The top bar holds the way back to the icons, the pages of the current app, search
 * (Ctrl+K: pages and records), "new", the bell and the user menu; the page gets the whole width, up to 1440.
 */
export async function StaffShell({
  user,
  badges,
  children,
}: {
  user: { name: string; role: Role; payslipHref?: string | null };
  /** Work waiting for this user, by page key. */
  badges?: NavBadges;
  children: React.ReactNode;
}) {
  const t = await getTranslations();
  const apps = appsFor(user.role);
  const pages = apps.flatMap((a) =>
    a.pages.map((p) => ({
      key: p.key,
      href: p.href,
      label: t(`nav.${p.key}`),
      app: a.pages.length > 1 ? t(`nav.apps.${a.key}`) : null,
    })),
  );
  const actions = quickActions(user.role).map((a) => ({ ...a, label: t(`search.actions.${a.key}`) }));
  return (
    <div className="flex min-h-dvh flex-col bg-canvas" data-shell="staff">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-3 focus:z-50 focus:rounded-control focus:bg-ink-950 focus:px-4 focus:py-2 focus:text-sm focus:text-cream"
      >
        {t("shell.skipToContent")}
      </a>
      <header className="sticky top-0 z-30 border-b border-ink-200 bg-canvas/90 backdrop-blur">
        <div className="mx-auto flex min-h-16 w-full max-w-[1440px] flex-wrap items-center gap-x-2 gap-y-1 px-4 py-1 sm:gap-x-4 md:px-8">
          <AppBar apps={apps} badges={badges} home={homeFor(user.role)} />
          <div className="sm:ms-auto sm:max-w-sm sm:flex-1">
            <CommandPalette pages={pages} actions={actions} />
          </div>
          <div className="flex items-center gap-1">
            <QuickNewMenu role={user.role} />
            <NotificationBell settingsHref="/notifications" />
            <UserMenu name={user.name} role={user.role} payslipHref={user.payslipHref} />
          </div>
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
  );
}
