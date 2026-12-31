"use client";
/** The launcher's icons: large tiles with the name under them, a count on those with work waiting. */
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { NavIcon } from "@/app/(staff)/_nav";
import { cn } from "@/lib/utils";
import { useUnread } from "@/modules/chat/components/use-unread";
import { NAV_ICONS } from "./icons";

export interface AppTile {
  key: string;
  href: string;
  label: string;
  icon: NavIcon;
  badge?: number;
}

/** `ink`: the apps on the first screen. `paper`: the pages of one app, so the two levels never look the same. */
export function AppGrid({ tiles, tone, label }: { tiles: AppTile[]; tone: "ink" | "paper"; label: string }) {
  const t = useTranslations("shell");
  const unread = useUnread().total;
  return (
    <nav aria-label={label}>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-2 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] sm:gap-x-4 sm:gap-y-8">
        {tiles.map((x) => {
          const Icon = NAV_ICONS[x.icon];
          const badge = x.key === "chats" ? unread : (x.badge ?? 0);
          return (
            <li key={x.key} className="flex justify-center">
              <Link
                href={x.href}
                className="group flex w-full flex-col items-center gap-3 rounded-card px-1 py-2 text-center focus-visible:outline-2 focus-visible:outline-gold-500"
              >
                <span
                  className={cn(
                    "relative grid size-20 shrink-0 place-items-center rounded-card transition-[transform,box-shadow,background-color] duration-150 ease-out group-hover:-translate-y-0.5 group-active:translate-y-0 group-active:scale-[0.97] motion-reduce:transform-none motion-reduce:transition-none sm:size-24",
                    tone === "ink"
                      ? "bg-ink-950 text-gold-400 shadow-raised group-hover:bg-ink-900"
                      : "bg-surface text-ink-900 shadow-card group-hover:shadow-raised",
                  )}
                >
                  <Icon className="size-9 sm:size-10" strokeWidth={1.5} aria-hidden />
                  {badge > 0 ? (
                    <span className="absolute -end-1.5 -top-1.5 grid h-7 min-w-7 place-items-center rounded-full bg-gold-300 px-2 text-sm font-medium text-ink-950 tabular ring-3 ring-canvas">
                      <span className="sr-only">{t("waiting")} </span>
                      {badge > 99 ? "99+" : badge}
                    </span>
                  ) : null}
                </span>
                <span className="max-w-full text-sm leading-snug font-medium text-balance wrap-break-word text-ink-900 sm:text-base">
                  {x.label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
