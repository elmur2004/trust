/**
 * May this open stream go on? Asked at every heartbeat with what the database says now: the session row, the user
 * (role, not banned) and the memberships. The context captured when the stream opened is never trusted again.
 */
import "server-only";
import { isRole, isScoped, type Ctx } from "@/lib/auth/permissions";
import type { SessionCtx } from "@/lib/auth/session";
import { isExpiredByPolicy } from "@/lib/auth/session-policy";
import { db } from "@/lib/db";
import { conversationFor } from "./service";

export async function streamAccess(ctx: SessionCtx, conversationId: string): Promise<"open" | "locked" | "closed"> {
  const s = await db.session.findUnique({
    where: { id: ctx.sessionId },
    select: {
      userId: true,
      createdAt: true,
      expiresAt: true,
      user: { select: { role: true, banned: true, mustChangePassword: true } },
    },
  });
  if (!s || s.userId !== ctx.userId || s.expiresAt <= new Date()) return "closed";
  const role = s.user.role;
  if (!isRole(role) || s.user.banned || s.user.mustChangePassword || isExpiredByPolicy(role, s.createdAt))
    return "closed";
  const client =
    role === "CLIENT"
      ? await db.client.findUnique({ where: { portalUserId: ctx.userId }, select: { id: true } })
      : null;
  // the same memberships the session loads (lib/auth/session.ts): a cancelled project is gone
  const memberships = isScoped(role)
    ? await db.projectMember.findMany({
        where: { userId: ctx.userId, project: { status: { not: "CANCELLED" } } },
        select: { projectId: true },
      })
    : [];
  const now: Ctx = {
    userId: ctx.userId,
    role,
    clientId: client?.id,
    projectIds: isScoped(role) ? memberships.map((m) => m.projectId) : undefined,
  };
  try {
    await conversationFor(now, conversationId);
    return "open";
  } catch (e) {
    return (e as { status?: number }).status === 423 ? "locked" : "closed";
  }
}
