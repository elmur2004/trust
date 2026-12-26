import { BellOff, ChevronLeft } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { PageHeader } from "@/components/trust/page-header";
import { StatusChip } from "@/components/trust/status-chip";
import { FilterBar, ListEmpty, SearchBox } from "@/components/trust/url-filters";
import { Card } from "@/components/ui/skeleton";
import { LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { CountBadge } from "@/modules/chat/components/unread-badge";
import { myConversations } from "@/modules/chat/repo";

export const generateMetadata = titleFrom("chat", "listTitle");

/** الشاتات: every chat this person may open, newest first, with what is unread. */
export default async function ChatsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const ctx = await requirePermission("chat.client", LIST);
  const t = await getTranslations("chat");
  const { q } = z.object({ q: z.string().max(80).optional() }).parse(await searchParams);
  const convs = await myConversations(ctx, { q });
  return (
    <>
      <PageHeader title={t("listTitle")} />
      <FilterBar search={<SearchBox placeholder={t("search")} />} />
      <Card className="p-0 md:p-0">
        {convs.length === 0 ? (
          <ListEmpty>
            <EmptyState title={t("noConversations")} />
          </ListEmpty>
        ) : (
          <ul className="divide-y divide-ink-200">
            {convs.map((c) => (
              <li key={c.id}>
                <Link
                  href={`/projects/${c.project.id}/chat${c.kind === "CLIENT" ? "?kind=CLIENT" : ""}`}
                  className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-ink-900">{c.project.name}</span>
                      <StatusChip tone={c.kind === "CLIENT" ? "gold" : "neutral"}>
                        {c.kind === "CLIENT" ? t("client") : t("internal")}
                      </StatusChip>
                      {c.muted ? (
                        <>
                          <BellOff aria-hidden className="size-4 text-ink-500" />
                          <span className="sr-only">{t("muted")}</span>
                        </>
                      ) : null}
                    </span>
                    <span className="block text-xs text-ink-500">{c.clientName}</span>
                    {c.last ? (
                      <span className="block truncate text-sm text-ink-500">
                        {c.last.card ? t("systemCard") : c.last.file ? t("fileMessage") : (c.last.text ?? t("deleted"))}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1 text-xs text-ink-500">
                    {c.last ? <DateText value={c.last.at} time /> : null}
                    <CountBadge n={c.unread} />
                  </span>
                  <ChevronLeft className="size-4 shrink-0 text-ink-400 ltr:-scale-x-100" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
