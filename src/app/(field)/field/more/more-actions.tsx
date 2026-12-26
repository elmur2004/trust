"use client";
import { Languages, LogOut } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSignOut, useToggleLocale } from "@/components/shells/user-menu";
import { Button } from "@/components/ui/button";

export function MoreActions() {
  const t = useTranslations();
  const [signOut, signOutDialog] = useSignOut();
  const { locale, toggle, pending } = useToggleLocale();
  return (
    <div className="grid gap-2">
      {signOutDialog}
      <Button variant="secondary" size="lg" onClick={toggle} loading={pending}>
        <Languages aria-hidden />
        {locale === "ar" ? t("shell.switchToEnglish") : t("shell.switchToArabic")}
      </Button>
      <Button variant="ghost" size="lg" className="text-danger-600" onClick={signOut}>
        <LogOut aria-hidden className="rtl:-scale-x-100" />
        {t("auth.logout")}
      </Button>
    </div>
  );
}
