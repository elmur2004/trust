import { getTranslations } from "next-intl/server";
import { AppGrid } from "@/components/shells/app-grid";
import { appBadge } from "@/components/shells/nav-active";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { navBadges } from "../_badges";
import { appHref, appsFor } from "../_nav";

export const generateMetadata = titleFrom("shell", "apps");

/** The first screen after signing in: one icon per app the role can open. */
export default async function HomePage() {
  const ctx = await requirePermission("dashboard.view");
  const t = await getTranslations();
  const badges = await navBadges(ctx);
  return (
    <div className="mx-auto max-w-5xl sm:pt-6">
      <h1 className="mb-8 text-center font-display text-2xl text-ink-900 sm:mb-12">
        {t("dashboard.welcome", { name: ctx.name ?? "" })}
      </h1>
      <AppGrid
        tone="ink"
        label={t("shell.mainNav")}
        tiles={appsFor(ctx.role).map((a) => ({
          key: a.key,
          href: appHref(a),
          label: t(`nav.apps.${a.key}`),
          icon: a.icon,
          badge: appBadge(a, badges),
        }))}
      />
    </div>
  );
}
