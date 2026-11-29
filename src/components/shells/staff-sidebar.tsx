"use client";
import { Menu, PanelRightClose, PanelRightOpen } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Dialog as D } from "radix-ui";
import { useState } from "react";
import type { NavGroup } from "@/app/(staff)/_nav";
import { Logo } from "@/components/trust/logo";
import { cn } from "@/lib/utils";
import { NAV_ICONS } from "./icons";

export const SIDEBAR_COOKIE = "trust_sidebar";

const isActive = (pathname: string | null, href: string) =>
  !!pathname && (pathname === href || pathname.startsWith(href + "/"));

/** Grouped nav list shared by the desktop sidebar and the mobile sheet. */
function NavList({
  groups,
  collapsed,
  onNavigate,
}: {
  groups: NavGroup[];
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const t = useTranslations();
  const pathname = usePathname();
  return (
    <>
      {groups.map((g) => (
        <div key={g.key} className="mt-4 first:mt-1">
          {collapsed ? (
            <div className="mx-auto my-2 h-px w-8 bg-ink-200" aria-hidden />
          ) : (
            <p className="px-3 pb-1 text-xs font-medium text-ink-500">{t(`nav.groups.${g.key}`)}</p>
          )}
          <ul className="space-y-0.5">
            {g.items.map((item) => {
              const Icon = NAV_ICONS[item.icon];
              const label = t(`nav.${item.key}`);
              const base = cn(
                "flex h-10 items-center gap-3 rounded-full px-3 text-sm transition-colors",
                collapsed && "justify-center px-0",
              );
              if (!item.ready) {
                return (
                  <li key={item.key}>
                    <span
                      role="link"
                      aria-disabled="true"
                      className={cn(base, "cursor-not-allowed text-ink-500")}
                      title={label}
                    >
                      <Icon className="size-4 shrink-0 text-ink-400" aria-hidden />
                      {collapsed ? (
                        <span className="sr-only">{label}</span>
                      ) : (
                        <span className="flex-1 truncate">{label}</span>
                      )}
                      {collapsed ? null : (
                        <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[11px] text-ink-500">
                          {t("shell.soon")}
                        </span>
                      )}
                    </span>
                  </li>
                );
              }
              const active = isActive(pathname, item.href);
              return (
                <li key={item.key}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    title={collapsed ? label : undefined}
                    className={cn(
                      base,
                      "focus-visible:outline-2 focus-visible:outline-gold-500",
                      active ? "bg-ink-950 text-cream" : "text-ink-700 hover:bg-ink-100",
                    )}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden />
                    {collapsed ? <span className="sr-only">{label}</span> : <span className="truncate">{label}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </>
  );
}

/** Start-side sidebar (right in RTL): 240 px, collapsible to 72 px icons. Hidden below md (see StaffMobileNav). */
export function StaffSidebar({ groups, collapsed: initial }: { groups: NavGroup[]; collapsed: boolean }) {
  const t = useTranslations();
  const [collapsed, setCollapsed] = useState(initial);

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "collapsed" : "open"}; path=/; max-age=31536000; samesite=lax`;
  };

  return (
    <aside
      data-collapsed={collapsed || undefined}
      className={cn(
        "sticky top-0 hidden h-dvh shrink-0 flex-col border-e border-ink-200 bg-surface transition-[width] duration-200 md:flex",
        collapsed ? "w-[72px]" : "w-60",
      )}
    >
      <div className={cn("flex h-16 items-center gap-2 px-4", collapsed && "justify-center px-0")}>
        <Logo compact={collapsed} tagline={t("app.tagline")} />
      </div>

      <nav aria-label={t("shell.mainNav")} className="flex-1 overflow-y-auto px-3 pb-4">
        <NavList groups={groups} collapsed={collapsed} />
      </nav>

      <button
        type="button"
        onClick={toggle}
        className="m-3 flex h-10 items-center justify-center gap-2 rounded-control text-sm text-ink-500 hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500"
        aria-label={collapsed ? t("shell.expand") : t("shell.collapse")}
        aria-expanded={!collapsed}
      >
        {/* Panel icons point toward the sidebar edge; flip them in LTR where the sidebar sits on the left. */}
        {collapsed ? (
          <PanelRightOpen className="size-4 ltr:-scale-x-100" aria-hidden />
        ) : (
          <PanelRightClose className="size-4 ltr:-scale-x-100" aria-hidden />
        )}
        {collapsed ? null : <span>{t("shell.collapse")}</span>}
      </button>
    </aside>
  );
}

/** Below md: a menu button that opens the same navigation in a start-side sheet. */
export function StaffMobileNav({ groups }: { groups: NavGroup[] }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  return (
    <D.Root open={open} onOpenChange={setOpen}>
      <D.Trigger
        className="grid size-10 place-items-center rounded-full text-ink-700 hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500 md:hidden"
        aria-label={t("shell.openMenu")}
      >
        <Menu className="size-5" aria-hidden />
      </D.Trigger>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-ink-950/40 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <D.Content className="fixed inset-y-0 start-0 z-50 flex w-72 max-w-[85vw] flex-col bg-surface shadow-pop focus:outline-none">
          <D.Title className="sr-only">{t("shell.mainNav")}</D.Title>
          <div className="flex h-16 items-center px-4">
            <Logo tagline={t("app.tagline")} />
          </div>
          <nav aria-label={t("shell.mainNav")} className="flex-1 overflow-y-auto px-3 pb-6">
            <NavList groups={groups} collapsed={false} onNavigate={() => setOpen(false)} />
          </nav>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
