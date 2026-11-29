import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/trust/logo";
import { LocaleSwitch } from "./locale-switch";

/** Shared frame for login / change-password / no-access. */
export async function AuthCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const t = await getTranslations();
  return (
    <main className="grid min-h-dvh place-items-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-card bg-surface p-6 shadow-card sm:p-8">
        <div className="mb-8 flex items-center justify-between gap-3">
          <Logo tagline={t("auth.tagline")} />
          <LocaleSwitch />
        </div>
        <h1 className="mb-1 font-display text-2xl text-ink-900">{title}</h1>
        {subtitle ? <p className="mb-6 text-sm text-ink-500">{subtitle}</p> : null}
        {children}
      </div>
    </main>
  );
}
