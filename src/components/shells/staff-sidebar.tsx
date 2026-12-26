"use client";
import { Menu, PanelRightClose, PanelRightOpen, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Dialog as D } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import type { NavGroup } from "@/app/(staff)/_nav";
import { Logo } from "@/components/trust/logo";
import { cn } from "@/lib/utils";
import { useUnread } from "@/modules/chat/components/use-unread";
import { NAV_ICONS } from "./icons";
import { activeNavKey } from "./nav-active";

export const SIDEBAR_COOKIE = "trust_sidebar";

/** Work waiting for this user, by nav key (e.g. approvals at their step). */
export type NavBadges = Partial<Record<string, number>>;

/** Grouped nav list shared by the desktop sidebar and the mobile sheet. The current item is always scrolled into view. */
function NavList({
  groups,
  badges = {},
  collapsed,
  touch,
  onNavigate,
}: {
  groups: NavGroup[];
  badges?: NavBadges;
  collapsed: boolean;
  touch?: boolean;
  onNavigate?: () => void;
}) {
  const t = useTranslations();
  const unread = useUnread().total;
  const current = activeNavKey(usePathname(), groups);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [current]);
  return (
    <div ref={root}>
      {groups.map((g, i) => (
        <div key={g.key} className={i === 0 ? "mt-1" : "mt-2.5"}>
          {i === 0 ? null : collapsed ? (
            <div className="mx-auto my-2 h-px w-8 bg-ink-200" aria-hidden />
          ) : (
            <p className="px-3 pb-0.5 text-xs leading-5 text-ink-500">{t(`nav.groups.${g.key}`)}</p>
          )}
          <ul aria-label={t(`nav.groups.${g.key}`)}>
            {g.items.map((item) => {
              const Icon = NAV_ICONS[item.icon];
              const label = t(`nav.${item.key}`);
              const badge = item.key === "chats" ? unread : (badges[item.key] ?? 0);
              const base = cn(
                "relative flex items-center gap-3 rounded-full px-3 text-sm transition-colors",
                touch ? "h-11" : "h-9",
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
              const active = current === item.key;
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
                      active ? "bg-ink-950 font-medium text-cream" : "text-ink-700 hover:bg-ink-100",
                    )}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden />
                    {collapsed ? (
                      <span className="sr-only">{label}</span>
                    ) : (
                      <span className="flex-1 truncate">{label}</span>
                    )}
                    {badge > 0 ? (
                      <span
                        className={cn(
                          "grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-xs font-medium tabular",
                          active ? "bg-cream text-ink-950" : "bg-gold-200 text-ink-950",
                          collapsed && "absolute end-1 top-0 h-4 min-w-4 px-1 text-[10px]",
                        )}
                      >
                        <span className="sr-only">{t("shell.waiting")} </span>
                        {badge > 99 ? "99+" : badge}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Start-side sidebar (right in RTL): 240 px, collapsible to 72 px icons. Hidden below md (see StaffMobileNav). */
export function StaffSidebar({
  groups,
  badges,
  collapsed: initial,
}: {
  groups: NavGroup[];
  badges?: NavBadges;
  collapsed: boolean;
}) {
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
        "sticky top-0 hidden h-dvh shrink-0 flex-col border-e border-ink-200 bg-surface transition-[width] duration-200 motion-reduce:transition-none md:flex",
        collapsed ? "w-[72px]" : "w-60",
      )}
    >
      <div className={cn("flex items-center gap-1 ps-4 pe-2", collapsed ? "flex-col gap-2 px-0 pt-3 pb-1" : "h-16")}>
        <Logo compact={collapsed} tagline={t("app.tagline")} className="min-w-0 flex-1" />
        <button
          type="button"
          onClick={toggle}
          className="grid size-9 shrink-0 place-items-center rounded-full text-ink-500 hover:bg-ink-100 hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-gold-500"
          aria-label={collapsed ? t("shell.expand") : t("shell.collapse")}
          title={collapsed ? t("shell.expand") : t("shell.collapse")}
          aria-expanded={!collapsed}
        >
          {/* Panel icons point toward the sidebar edge; flip them in LTR where the sidebar sits on the left. */}
          {collapsed ? (
            <PanelRightOpen className="size-4 ltr:-scale-x-100" aria-hidden />
          ) : (
            <PanelRightClose className="size-4 ltr:-scale-x-100" aria-hidden />
          )}
        </button>
      </div>

      <nav aria-label={t("shell.mainNav")} className="flex-1 scroll-py-4 overflow-y-auto px-3 pb-4">
        <NavList groups={groups} badges={badges} collapsed={collapsed} />
      </nav>
    </aside>
  );
}

/** Below md: a menu button that opens the same navigation in a start-side sheet. */
export function StaffMobileNav({ groups, badges }: { groups: NavGroup[]; badges?: NavBadges }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  return (
    <D.Root open={open} onOpenChange={setOpen}>
      <D.Trigger
        className="-ms-2 grid size-11 place-items-center rounded-full text-ink-700 hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500 md:hidden"
        aria-label={t("shell.openMenu")}
      >
        <Menu className="size-5" aria-hidden />
      </D.Trigger>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-ink-950/40 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <D.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 start-0 z-50 flex w-72 max-w-[85vw] flex-col bg-surface shadow-pop focus:outline-none data-[state=open]:animate-in ltr:data-[state=open]:slide-in-from-left rtl:data-[state=open]:slide-in-from-right"
        >
          <D.Title className="sr-only">{t("shell.mainNav")}</D.Title>
          <div className="flex h-16 items-center justify-between gap-2 ps-4 pe-2">
            <Logo tagline={t("app.tagline")} />
            <D.Close
              className="grid size-11 place-items-center rounded-full text-ink-500 hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500"
              aria-label={t("common.close")}
            >
              <X className="size-5" aria-hidden />
            </D.Close>
          </div>
          <nav
            aria-label={t("shell.mainNav")}
            className="flex-1 overflow-y-auto overscroll-contain px-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          >
            <NavList groups={groups} badges={badges} collapsed={false} touch onNavigate={() => setOpen(false)} />
          </nav>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
