"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { PushRuntime } from "@/components/push/push-runtime";
import { Logo } from "@/components/trust/logo";
import { UnreadBadge } from "@/modules/chat/components/unread-badge";
import { NotificationBell } from "./notification-bell";
import { UserMenu } from "./user-menu";

const PILLS = [
  { key: "progress", path: "" },
  { key: "estimate", path: "/estimate" },
  { key: "gallery", path: "/gallery" },
  { key: "chat", path: "/chat" },
  { key: "invoices", path: "/invoices" },
] as const;

/** First segments under /portal that are pages, not a project id. */
const PAGES = new Set(["gallery", "notifications", "quotations"]);

/** Client portal: Finexy-style pill top nav. */
export function PortalShell({ user, children }: { user: { name: string }; children: React.ReactNode }) {
  const t = useTranslations();
  const path = usePathname() ?? "/portal";
  // /portal/<projectId>/… — the pills point at the current project (the picker has none yet)
  const seg = path.split("/")[2];
  const projectId = seg && !PAGES.has(seg) ? seg : null;
  const hrefOf = (p: (typeof PILLS)[number]) =>
    projectId ? `/portal/${projectId}${p.path}` : p.path ? null : "/portal";
  const current = (href: string, p: (typeof PILLS)[number]) => (p.path ? path.startsWith(href) : path === href);
  return (
    <div className="min-h-dvh bg-canvas" data-shell="portal">
      <header className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-4 md:px-8">
        <Logo tagline={t("app.tagline")} />
        <nav aria-label={t("shell.mainNav")} className="order-3 w-full min-w-0 md:order-none md:ms-6 md:w-auto">
          <ul className="no-scrollbar flex gap-0.5 overflow-x-auto rounded-full bg-surface p-1 shadow-card md:gap-1">
            {PILLS.map((p) => {
              const href = hrefOf(p);
              return (
                <li key={p.key} className="shrink-0 grow">
                  {href ? (
                    <Link
                      href={href}
                      aria-current={current(href, p) ? "page" : undefined}
                      className="flex min-h-11 items-center justify-center rounded-full px-2.5 text-sm text-ink-700 hover:bg-ink-100 aria-[current=page]:bg-ink-950 aria-[current=page]:text-cream md:px-4"
                    >
                      {t(`portal.nav.${p.key}`)}
                      {p.key === "chat" && projectId ? <UnreadBadge projectId={projectId} className="ms-1" /> : null}
                    </Link>
                  ) : (
                    <span
                      role="link"
                      aria-disabled="true"
                      className="flex min-h-11 cursor-not-allowed items-center justify-center gap-1.5 rounded-full px-2.5 text-sm text-ink-500 md:px-4"
                    >
                      {t(`portal.nav.${p.key}`)}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="ms-auto flex items-center gap-1">
          <NotificationBell settingsHref="/portal/notifications" />
          <UserMenu name={user.name} role="CLIENT" />
        </div>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-4 pb-12 md:px-8">
        {children}
      </main>
      <PushRuntime />
    </div>
  );
}
