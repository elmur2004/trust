"use client";
/**
 * The start of the top bar: the grid button back to the icons, then the app you are in with its other pages one tap
 * away. On the first screen there is nothing to go back to, so the logo stands there.
 */
import { ChevronDown, LayoutGrid } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import type { NavApp, NavBadges } from "@/app/(staff)/_nav";
import { Logo } from "@/components/trust/logo";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useUnread } from "@/modules/chat/components/use-unread";
import { NAV_ICONS } from "./icons";
import { activeNav, appBadge } from "./nav-active";

/** On a phone it takes what the buttons leave; with enlarged text that is too little and the buttons go below it. */
const ROOM = "max-sm:min-w-32 max-sm:flex-1";

export function AppBar({ apps, badges = {}, home }: { apps: NavApp[]; badges?: NavBadges; home: string }) {
  const t = useTranslations();
  const pathname = usePathname();
  const unread = useUnread().total;
  const here = activeNav(pathname, apps);
  if (pathname === home) return <Logo tagline={t("app.tagline")} className={ROOM} />;

  const waiting = unread + apps.reduce((n, a) => n + appBadge(a, badges), 0);
  const name = here ? t(`nav.apps.${here.app.key}`) : null;
  return (
    <nav aria-label={t("shell.mainNav")} className={cn("flex min-w-0 items-center gap-1", ROOM)}>
      <Link
        href={home}
        title={t("shell.apps")}
        className="relative grid size-11 shrink-0 place-items-center rounded-control bg-ink-950 text-gold-400 transition-colors hover:bg-ink-900 focus-visible:outline-2 focus-visible:outline-gold-500"
      >
        <LayoutGrid className="size-5" aria-hidden />
        <span className="sr-only">{t("shell.apps")}</span>
        {waiting > 0 ? (
          <span className="absolute -end-0.5 -top-0.5 size-3 rounded-full bg-gold-300 ring-2 ring-canvas">
            <span className="sr-only">
              {" "}
              {t("shell.waiting")} {waiting}
            </span>
          </span>
        ) : null}
      </Link>
      {here && here.app.pages.length > 1 ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            className="flex h-11 min-w-0 items-center gap-2 rounded-control px-2.5 font-display text-base text-ink-900 hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500 data-[state=open]:bg-ink-100 max-sm:gap-1 max-sm:px-1.5"
            aria-label={t("shell.appPages", { app: name! })}
          >
            <span className="truncate">{name}</span>
            <ChevronDown className="size-4 shrink-0 text-ink-500 max-[22rem]:hidden" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-[70dvh] min-w-64 overflow-y-auto">
            {here.app.pages.map((p) => {
              const Icon = NAV_ICONS[p.icon];
              const active = p.key === here.page?.key;
              return (
                <DropdownMenuItem key={p.key} asChild>
                  <Link
                    href={p.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(active && "bg-gold-50 font-medium")}
                  >
                    <Icon aria-hidden />
                    {t(`nav.${p.key}`)}
                  </Link>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : here ? (
        <span className="flex h-11 min-w-0 items-center px-2.5 font-display text-base text-ink-900">
          <span className="truncate">{name}</span>
        </span>
      ) : null}
    </nav>
  );
}
