import { redirect } from "next/navigation";
import { requireCtx } from "@/lib/auth/session";
import { conversationFor } from "@/modules/chat/service";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "chat");

/** A chat's own address (notifications and push point here): opens the project's chat tab on it. */
export default async function ChatRedirect({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const c = await conversationFor(ctx, id);
  redirect(`/projects/${c.projectId}/chat${c.kind === "CLIENT" ? "?kind=CLIENT" : ""}`);
}
