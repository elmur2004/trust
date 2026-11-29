import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/trust/empty-state";
import { Card } from "@/components/ui/skeleton";
import { requirePortalCtx } from "@/lib/auth/session";
import { conversationIdFor } from "@/modules/chat/repo";
import { ChatThread } from "@/modules/chat/components/chat-thread";

/** The client chat of the project (never the internal one). */
export default async function PortalProjectChat({ params }: { params: Promise<{ projectId: string }> }) {
  const ctx = await requirePortalCtx();
  const { projectId } = await params;
  const t = await getTranslations("portalPages");
  const id = await conversationIdFor(ctx, projectId, "CLIENT");
  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl text-ink-900">{t("chatTitle")}</h1>
      <Card>
        {id ? (
          <ChatThread conversationId={id} projectId={projectId} className="h-[65dvh]" />
        ) : (
          <EmptyState title={t("chatEmpty")} />
        )}
      </Card>
    </div>
  );
}
