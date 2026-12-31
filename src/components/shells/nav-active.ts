import type { NavApp, NavBadges, NavPage } from "@/app/(staff)/_nav";

// Kept apart from _nav.ts, which pulls in the permission matrix: the top bar is a client component.

export const appBadge = (app: NavApp, badges: NavBadges) => app.pages.reduce((n, p) => n + (badges[p.key] ?? 0), 0);

/**
 * The app and page an address belongs to: the longest matching page wins, so /settings/users is "users" and not
 * "settings" too. An app's own icons (/home/<app>) belong to that app with no page marked.
 */
export function activeNav(pathname: string | null, apps: NavApp[]): { app: NavApp; page: NavPage | null } | null {
  if (!pathname) return null;
  let best: { app: NavApp; page: NavPage | null } | null = null;
  for (const app of apps) {
    if (pathname === `/home/${app.key}`) return { app, page: null };
    for (const page of app.pages)
      if (
        (pathname === page.href || pathname.startsWith(`${page.href}/`)) &&
        page.href.length > (best?.page?.href.length ?? 0)
      )
        best = { app, page };
  }
  return best;
}
