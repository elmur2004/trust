import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AppGrid } from "@/components/shells/app-grid";
import { NAV_ICONS } from "@/components/shells/icons";
import { requirePermission } from "@/lib/auth/session";
import { navBadges } from "../../_badges";
import { APPS, HOME, appHref, appsFor } from "../../_nav";

type Props = { params: Promise<{ app: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { app } = await params;
  const t = await getTranslations("nav.apps");
  return { title: APPS.some((a) => a.key === app) ? t(app) : undefined };
}

/** The icons under one app. An app with a single page has none, so its address opens that page. */
export default async function AppPage({ params }: Props) {
  const ctx = await requirePermission("dashboard.view");
  const { app: key } = await params;
  const app = appsFor(ctx.role).find((a) => a.key === key);
  if (!app) notFound();
  if (app.pages.length === 1) redirect(appHref(app));
  const t = await getTranslations();
  const badges = await navBadges(ctx);
  const Icon = NAV_ICONS[app.icon];
  return (
    <div className="mx-auto max-w-5xl sm:pt-6">
      <header className="mb-8 flex flex-col items-center gap-3 text-center sm:mb-12">
        <span className="grid size-14 place-items-center rounded-panel bg-ink-950 text-gold-400" aria-hidden>
          <Icon className="size-7" strokeWidth={1.5} />
        </span>
        <h1 className="font-display text-2xl text-ink-900">{t(`nav.apps.${app.key}`)}</h1>
        <Link
          href={HOME}
          className="tap-area text-sm text-ink-500 underline-offset-4 hover:text-ink-900 hover:underline focus-visible:outline-2 focus-visible:outline-gold-500"
        >
          {t("shell.allApps")}
        </Link>
      </header>
      <AppGrid
        tone="paper"
        label={t(`nav.apps.${app.key}`)}
        tiles={app.pages.map((p) => ({
          key: p.key,
          href: p.href,
          label: t(`nav.${p.key}`),
          icon: p.icon,
          badge: badges[p.key],
        }))}
      />
    </div>
  );
}
