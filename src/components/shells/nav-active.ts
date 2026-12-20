import type { NavGroup } from "@/app/(staff)/_nav";

// Kept apart from _nav.ts, which pulls in the permission matrix: the sidebar is a client component.

/** Module root each item lights up for, where it is not the link itself (/catalog/materials is still "catalog"). */
const ROOT: Record<string, string> = { catalog: "/catalog", finance: "/finance" };

/** The one current item for a path: the longest matching root, so /settings/users is "users" and not "settings" too. */
export function activeNavKey(pathname: string | null, groups: NavGroup[]): string | null {
  if (!pathname) return null;
  let best: { key: string; len: number } | null = null;
  for (const i of groups.flatMap((g) => g.items)) {
    const root = ROOT[i.key] ?? i.href;
    if ((pathname === root || pathname.startsWith(`${root}/`)) && root.length > (best?.len ?? 0))
      best = { key: i.key, len: root.length };
  }
  return best?.key ?? null;
}
