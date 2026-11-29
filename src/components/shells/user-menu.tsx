"use client";
import { ChevronDown, KeyRound, Languages, LogOut } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth/client";
import type { Role } from "@/lib/auth/permissions";
import { cn } from "@/lib/utils";
import { setLocaleAction } from "@/modules/users/actions";

export const initials = (name: string) =>
  name
    .replace(/^(م|أ|د)\.\s*/u, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("‌"); // ZWNJ keeps Arabic initials as separate letters

export function useSignOut() {
  const router = useRouter();
  return async () => {
    await authClient.signOut();
    router.replace("/login");
    router.refresh();
  };
}

export function useToggleLocale() {
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  const toggle = () =>
    start(async () => {
      await setLocaleAction({ locale: locale === "ar" ? "en" : "ar" });
      router.refresh();
    });
  return { locale, toggle, pending };
}

export function UserMenu({ name, role, compact }: { name: string; role: Role; compact?: boolean }) {
  const t = useTranslations();
  const signOut = useSignOut();
  const { locale, toggle, pending } = useToggleLocale();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "flex items-center gap-2 rounded-full ps-1 pe-3 text-start hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500",
          compact ? "h-12 min-w-12" : "h-10",
        )}
        aria-label={t("shell.userMenu")}
      >
        <span
          className="grid size-8 place-items-center rounded-full bg-ink-950 font-display text-xs text-cream"
          aria-hidden
        >
          {initials(name)}
        </span>
        {compact ? null : (
          <span className="hidden leading-tight sm:block">
            <span className="block max-w-40 truncate text-sm text-ink-900">{name}</span>
            <span className="block text-xs text-ink-500">{t(`roles.${role}`)}</span>
          </span>
        )}
        <ChevronDown className="size-4 text-ink-400" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>
          <span className="block text-sm text-ink-900">{name}</span>
          {t(`roles.${role}`)}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={toggle} disabled={pending}>
          <Languages aria-hidden />
          {locale === "ar" ? t("shell.switchToEnglish") : t("shell.switchToArabic")}
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/change-password">
            <KeyRound aria-hidden />
            {t("auth.changePassword.title")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={signOut} className="text-danger-600">
          <LogOut aria-hidden className="rtl:-scale-x-100" />
          {t("auth.logout")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
