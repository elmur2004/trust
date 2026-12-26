"use client";
import { Cloud, CloudOff } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import type { FieldNavItem } from "@/app/(field)/field/_nav";
import { Logo } from "@/components/trust/logo";
import { useOnline } from "@/field/use-online";
import type { Role } from "@/lib/auth/permissions";
import { cn } from "@/lib/utils";
import { CountBadge } from "@/modules/chat/components/unread-badge";
import { useUnread } from "@/modules/chat/components/use-unread";
import { FIELD_ICONS } from "./icons";
import { NotificationBell } from "./notification-bell";
import { UserMenu } from "./user-menu";

/** Pages opened from a tab that live under their own address: the tab they came from stays marked. */
const SUB_PAGES: Record<string, string[]> = {
  "/field": ["/field/morning", "/field/report", "/field/ping"],
  "/field/tasks": ["/field/photos"],
  "/field/more": ["/field/payslip", "/field/chat", "/field/notifications", "/field/visits", "/field/onboarding"],
};
const isActive = (pathname: string | null, href: string) =>
  !!pathname &&
  (pathname === href ||
    (href !== "/field" && pathname.startsWith(href + "/")) ||
    (SUB_PAGES[href] ?? []).some((p) => pathname === p || pathname.startsWith(p + "/")));

/** Mobile PWA shell: compact header, content, thumb-reachable bottom nav with 48 px+ targets. */
export function FieldShell({
  user,
  items,
  children,
}: {
  user: { name: string; role: Role };
  items: FieldNavItem[];
  children: React.ReactNode;
}) {
  const t = useTranslations();
  const pathname = usePathname();
  const online = useOnline();
  const unread = useUnread().total;
  return (
    <div className="flex min-h-dvh flex-col bg-canvas" data-shell="field">
      <header className="@container sticky top-0 z-30 flex min-h-16 items-center gap-2 border-b border-ink-200 bg-canvas/90 px-4 pt-[env(safe-area-inset-top)] backdrop-blur">
        <Logo compact />
        {/* container units follow the text size too: large text drops the wordmark before it can push the menu off screen */}
        <p className="hidden font-display text-sm tracking-[0.3em] text-ink-900 @min-[17rem]:block">TRUST</p>
        <span
          role="status"
          className={cn(
            "ms-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs",
            online ? "bg-success-50 text-success-600" : "bg-warning-50 text-warning-700",
          )}
        >
          {online ? <Cloud className="size-3.5" aria-hidden /> : <CloudOff className="size-3.5" aria-hidden />}
          <span className="sr-only @min-[14rem]:not-sr-only">{online ? t("shell.online") : t("shell.offline")}</span>
        </span>
        <NotificationBell settingsHref="/field/notifications" />
        <UserMenu name={user.name} role={user.role} compact />
      </header>

      <main id="main" className="mx-auto w-full max-w-xl flex-1 px-4 py-4 pb-28">
        {children}
      </main>

      <nav
        aria-label={t("shell.mainNav")}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-ink-200 bg-surface pb-[env(safe-area-inset-bottom)]"
      >
        <ul className="mx-auto flex max-w-xl">
          {items.map((item) => {
            const Icon = FIELD_ICONS[item.key];
            const active = isActive(pathname, item.href);
            return (
              <li key={item.key} className="min-w-0 flex-1">
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs focus-visible:outline-2 focus-visible:outline-gold-500",
                    active ? "text-ink-950" : "text-ink-500",
                    item.key === "more" && unread > 0 && "relative",
                  )}
                >
                  <span
                    className={cn("grid h-7 w-12 max-w-full place-items-center rounded-full", active && "bg-gold-100")}
                  >
                    <Icon className="size-5" aria-hidden />
                  </span>
                  {t(`field.nav.${item.key}`)}
                  {/* the chats live under "المزيد" */}
                  {item.key === "more" ? <CountBadge n={unread} className="absolute end-1 top-1" /> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
