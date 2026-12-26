import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { EmptyState } from "@/components/trust/empty-state";
import { Card } from "@/components/ui/skeleton";
import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { ChatThread } from "@/modules/chat/components/chat-thread";
import { UnreadBadge } from "@/modules/chat/components/unread-badge";
import { conversationIdFor } from "@/modules/chat/repo";
import { projectFor } from "@/modules/projects/cached";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "projectChat");

const pill =
  "flex min-h-11 items-center gap-2 rounded-full border border-ink-200 px-4 text-sm aria-[current=page]:border-ink-950 aria-[current=page]:bg-ink-950 aria-[current=page]:text-cream";

/** The project's chats for staff: the internal one (team only) and the client one, with what is unread in each. */
export default async function ProjectChatPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const ctx = await requirePermission("project.view", LIST);
  const { id } = await params;
  const p = await projectFor(ctx, id);
  const t = await getTranslations("chat");
  const { kind } = z.object({ kind: z.enum(["INTERNAL", "CLIENT"]).optional() }).parse(await searchParams);
  const current = kind ?? "INTERNAL";
  const ids = {
    INTERNAL: await conversationIdFor(ctx, p.id, "INTERNAL"),
    CLIENT: await conversationIdFor(ctx, p.id, "CLIENT"),
  };
  const convId = ids[current];
  return (
    <div className="space-y-3">
      <nav aria-label={t("conversations")} className="flex gap-2">
        {(["INTERNAL", "CLIENT"] as const).map((k) => (
          <Link
            key={k}
            href={k === "INTERNAL" ? `/projects/${p.id}/chat` : `/projects/${p.id}/chat?kind=CLIENT`}
            aria-current={current === k ? "page" : undefined}
            className={pill}
          >
            {k === "INTERNAL" ? t("internal") : t("client")}
            {/* the open one is being read right now */}
            {current === k ? null : <UnreadBadge conversationId={ids[k]} />}
          </Link>
        ))}
      </nav>
      <Card>
        {convId ? (
          <ChatThread
            key={convId}
            conversationId={convId}
            projectId={p.id}
            role={ctx.role}
            canAttach={can(ctx, "media.upload", { projectId: p.id })}
            className="h-[70dvh]"
          />
        ) : (
          <EmptyState title={t("noConversations")} />
        )}
      </Card>
    </div>
  );
}
