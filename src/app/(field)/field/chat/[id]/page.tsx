import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { can } from "@/lib/auth/permissions";
import { requireCtx } from "@/lib/auth/session";
import { ChatThread } from "@/modules/chat/components/chat-thread";
import { conversationFor } from "@/modules/chat/service";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "chat");

export default async function FieldChatThread({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const c = await conversationFor(ctx, id);
  const t = await getTranslations("chat");
  return (
    <div className="space-y-3">
      <div>
        <Link
          href="/field/chat"
          className="inline-flex min-h-11 items-center gap-1 text-sm text-ink-500 hover:underline"
        >
          <ChevronRight aria-hidden className="size-4 ltr:-scale-x-100" />
          {t("conversations")}
        </Link>
        <h1 className="font-display text-xl text-ink-900">
          {c.project.name} · {c.kind === "CLIENT" ? t("client") : t("internal")}
        </h1>
      </div>
      <ChatThread
        conversationId={c.id}
        projectId={c.projectId}
        role={ctx.role}
        canAttach={can(ctx, "media.upload", { projectId: c.projectId })}
        className="h-[70dvh]"
      />
    </div>
  );
}
