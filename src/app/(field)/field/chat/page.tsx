import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { StatusChip } from "@/components/trust/status-chip";
import { Card } from "@/components/ui/skeleton";
import { LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { myConversations } from "@/modules/chat/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "chats");

/** Field: the project chats this user belongs to, newest first (`?project=` from a notification: that site's). */
export default async function FieldChatList({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const ctx = await requirePermission("chat.internal", LIST);
  const t = await getTranslations("chat");
  const { project } = z.object({ project: z.string().max(64).optional() }).parse(await searchParams);
  const convs = await myConversations(ctx, { projectId: project });
  return (
    <div className="space-y-4">
      <h1 className="font-display text-xl text-ink-900">{t("conversations")}</h1>
      <Card className="p-0 md:p-0">
        {convs.length === 0 ? <p className="p-4 text-sm text-ink-500">{t("noConversations")}</p> : null}
        <ul className="divide-y divide-ink-200">
          {convs.map((c) => (
            <li key={c.id}>
              <Link
                href={`/field/chat/${c.id}`}
                className="flex min-h-16 items-center gap-3 px-4 py-2 hover:bg-ink-100"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-ink-900">
                    {c.project.name} · {c.kind === "CLIENT" ? t("client") : t("internal")}
                  </span>
                  {c.last?.text || c.last?.card || c.last?.file ? (
                    <span className="block truncate text-sm text-ink-500">
                      {c.last.card ? t("systemCard") : c.last.file ? t("fileMessage") : c.last.text}
                    </span>
                  ) : null}
                </span>
                {c.unread ? <StatusChip tone="info">{t("unread", { n: c.unread })}</StatusChip> : null}
                <ChevronLeft className="size-4 text-ink-400 ltr:-scale-x-100" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
