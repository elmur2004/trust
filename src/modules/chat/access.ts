/** Who may open a project's chat (docs/plans/phase-7.md Q14). One rule for the chats and for the files sent in them. */
import "server-only";
import { can, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

export type ChatKind = "CLIENT" | "INTERNAL";

/**
 * Staff side: the permission matrix, and for a storekeeper (not scoped to sites elsewhere) membership of this one,
 * because a chat is for the site's team only.
 */
export async function staffMayOpenChat(ctx: Ctx, projectId: string, kind: ChatKind) {
  if (!can(ctx, kind === "CLIENT" ? "chat.client" : "chat.internal", { projectId })) return false;
  if (ctx.role !== "STOREKEEPER") return true;
  return !!(await db.projectMember.findFirst({
    where: { projectId, userId: ctx.userId },
    select: { userId: true },
  }));
}
