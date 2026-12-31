"use client";
import { ChevronDown, KeyRound, Languages, LogOut, ReceiptText } from "lucide-react";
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
import { useConfirm } from "@/components/trust/confirm";
import { unsentCount } from "@/field/outbox/outbox";
import { forgetPages } from "@/field/pages";
import { authClient } from "@/lib/auth/client";
import type { Role } from "@/lib/auth/permissions";
import { silencePush } from "@/lib/push/client";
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

/** Sign out; with writes still on the phone, it says first that they wait there for this account. */
export function useSignOut(): [signOut: () => Promise<void>, dialog: React.ReactNode] {
  const router = useRouter();
  const t = useTranslations();
  const [ask, dialog] = useConfirm();
  const signOut = async () => {
    const unsent = await unsentCount().catch(() => 0); // no local store on this device: nothing to lose
    if (
      unsent > 0 &&
      !(await ask({
        title: t("shell.unsentTitle", { n: unsent }),
        body: t("shell.unsentBody"),
        action: t("auth.logout"),
        danger: true,
      }))
    )
      return;
    await silencePush().catch(() => undefined); // the next person on this phone must not get this user's messages
    await authClient.signOut();
    await forgetPages(); // their pages and cached reads carry their amounts
    router.replace("/login");
    router.refresh();
  };
  return [signOut, dialog];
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

export function UserMenu({
  name,
  role,
  compact,
  payslipHref,
}: {
  name: string;
  role: Role;
  compact?: boolean;
  /** Set when the person has an employee file and a payslip page. */
  payslipHref?: string | null;
}) {
  const t = useTranslations();
  const [signOut, signOutDialog] = useSignOut();
  const { locale, toggle, pending } = useToggleLocale();

  return (
    <>
      {signOutDialog}
      <DropdownMenu>
        <DropdownMenuTrigger
          className={cn(
            "flex items-center gap-2 rounded-full ps-1 pe-1 text-start hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500 sm:pe-3",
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
          <ChevronDown className="size-4 text-ink-400 max-sm:hidden" aria-hidden />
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
          {payslipHref ? (
            <DropdownMenuItem asChild>
              <Link href={payslipHref}>
                <ReceiptText aria-hidden />
                {t("fieldPayslip.mine")}
              </Link>
            </DropdownMenuItem>
          ) : null}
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
    </>
  );
}
