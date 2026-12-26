"use client";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { useUnread } from "./use-unread";

/** The number on its own; nothing when there is nothing new. */
export function CountBadge({ n, className }: { n: number; className?: string }) {
  const t = useTranslations("chat");
  if (n <= 0) return null;
  return (
    <span
      className={cn(
        "inline-grid h-5 min-w-5 place-items-center rounded-full bg-gold-200 px-1.5 text-xs font-medium text-ink-950 tabular",
        className,
      )}
    >
      <span aria-hidden>{n > 99 ? "99+" : n}</span>
      <span className="sr-only">{t("unread", { n })}</span>
    </span>
  );
}

/** Live unread count: of one conversation, of one project, or of everything. */
export function UnreadBadge({
  conversationId,
  projectId,
  className,
}: {
  conversationId?: string | null;
  projectId?: string | null;
  className?: string;
}) {
  const c = useUnread();
  const n = conversationId ? c.conversations[conversationId] : projectId ? c.projects[projectId] : c.total;
  return <CountBadge n={n ?? 0} className={className} />;
}
