import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/trust/logo";
import { PlanDrawing } from "@/components/trust/plan-drawing";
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
    <main className="grid min-h-dvh grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* wide screens: the company before the form, drawn as the thing it builds */}
      <div className="relative hidden flex-col justify-between overflow-clip bg-ink-950 p-10 text-cream lg:flex xl:p-14">
        <PlanDrawing className="my-auto w-full max-w-xl self-center" />
        <p className="max-w-sm">
          <span className="font-display text-2xl tracking-[0.3em]">TRUST</span>
          <span className="mt-1 block text-sm text-gold-300">{t("auth.tagline")}</span>
        </p>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] place-items-center p-4 sm:p-6">
        <div className="w-full max-w-md rounded-card bg-surface p-6 shadow-card max-[22rem]:p-5 sm:p-8">
          <div className="mb-8 flex flex-wrap items-center justify-between gap-3 lg:justify-end">
            <Logo tagline={t("auth.tagline")} className="flex-1 basis-32 lg:hidden [&_p]:whitespace-normal" />
            <LocaleSwitch />
          </div>
          <h1 className="mb-1 font-display text-2xl text-ink-900">{title}</h1>
          {subtitle ? <p className="mb-6 text-sm text-ink-500">{subtitle}</p> : null}
          {children}
        </div>
      </div>
    </main>
  );
}
