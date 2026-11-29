import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { EmptyState } from "@/components/trust/empty-state";
import { Card } from "@/components/ui/skeleton";
import { LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { ChatThread } from "@/modules/chat/components/chat-thread";
import { conversationIdFor } from "@/modules/chat/repo";
import { projectFor } from "@/modules/projects/cached";

const pill =
  "flex min-h-11 items-center rounded-full border border-ink-200 px-4 text-sm aria-[current=page]:border-ink-950 aria-[current=page]:bg-ink-950 aria-[current=page]:text-cream";

/** The project's chats for staff: the internal one (team only) and the client one. */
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
  const convId = await conversationIdFor(ctx, p.id, current);
  return (
    <div className="space-y-3">
      <nav aria-label={t("conversations")} className="flex gap-2">
        <Link
          href={`/projects/${p.id}/chat`}
          aria-current={current === "INTERNAL" ? "page" : undefined}
          className={pill}
        >
          {t("internal")}
        </Link>
        <Link
          href={`/projects/${p.id}/chat?kind=CLIENT`}
          aria-current={current === "CLIENT" ? "page" : undefined}
          className={pill}
        >
          {t("client")}
        </Link>
      </nav>
      <Card>
        {convId ? (
          <ChatThread key={convId} conversationId={convId} projectId={p.id} canAttach className="h-[60dvh]" />
        ) : (
          <EmptyState title={t("noConversations")} />
        )}
      </Card>
    </div>
  );
}
