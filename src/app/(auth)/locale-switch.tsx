"use client";
import { Languages } from "lucide-react";
import { useTranslations } from "next-intl";
import { useToggleLocale } from "@/components/shells/user-menu";

export function LocaleSwitch() {
  const t = useTranslations("shell");
  const { locale, toggle, pending } = useToggleLocale();
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={pending}
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-ink-200 px-3 text-xs text-ink-700 hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500 disabled:opacity-50 pointer-coarse:h-11"
      aria-label={t("locale")}
    >
      <Languages className="size-3.5" aria-hidden />
      {locale === "ar" ? t("switchToEnglish") : t("switchToArabic")}
    </button>
  );
}
