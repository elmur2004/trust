/** Chat reads: conversation lists with unread counts, and message pages (portal users get portal DTOs). */
import "server-only";
import { can, LIST, scopedProjectWhere, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { Forbidden } from "@/lib/errors";
import { toPortalMessage, type PortalMessageDTO } from "@/modules/portal/dto.portal";
import { assertAccess, conversationFor } from "./service";

const OFFICE = ["OWNER", "MANAGER", "ACCOUNTANT"];

/** The conversations a staff/field user may open, with unread counts (newest activity first). */
export async function myConversations(ctx: Ctx, projectId?: string) {
  // clients use the portal pages (lock-aware); roles without a chat permission (e.g. DESIGNER) see none
  if (ctx.role === "CLIENT") throw Forbidden();
  const kinds = (["INTERNAL", "CLIENT"] as const).filter((k) =>
    can(ctx, k === "CLIENT" ? "chat.client" : "chat.internal", LIST),
  );
  if (kinds.length === 0) throw Forbidden();
  const office = OFFICE.includes(ctx.role);
  const projects = await db.project.findMany({
    where: {
      ...(projectId ? { id: projectId } : {}),
      // only owner/manager/accountant see every chat; everyone else needs the project (storekeepers: membership)
      ...(office
        ? {}
        : ctx.role === "STOREKEEPER"
          ? { members: { some: { userId: ctx.userId } } }
          : { AND: [scopedProjectWhere(ctx), { members: { some: { userId: ctx.userId } } }] }),
      status: { not: "CLOSED" },
    },
    select: { id: true, name: true, code: true },
    orderBy: { code: "asc" },
  });
  const convs = await db.conversation.findMany({
    where: { projectId: { in: projects.map((p) => p.id) }, kind: { in: [...kinds] } },
    select: {
      id: true,
      kind: true,
      projectId: true,
      members: { where: { userId: ctx.userId }, select: { lastReadAt: true, muted: true } },
      messages: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { body: true, card: true, createdAt: true, deletedAt: true },
      },
    },
  });
  const out = [];
  for (const c of convs) {
    const lastRead = c.members[0]?.lastReadAt ?? new Date(0);
    const unread = await db.message.count({
      where: { conversationId: c.id, createdAt: { gt: lastRead }, NOT: { authorId: ctx.userId } },
    });
    const p = projects.find((x) => x.id === c.projectId)!;
    const last = c.messages[0];
    out.push({
      id: c.id,
      kind: c.kind,
      project: p,
      unread,
      last: last
        ? {
            text: last.deletedAt || last.card ? null : last.body,
            card: !last.deletedAt && !!last.card,
            at: last.createdAt.toISOString(),
          }
        : null,
    });
  }
  return out.sort(
    (a, b) => (b.last?.at ?? "").localeCompare(a.last?.at ?? "") || a.project.code.localeCompare(b.project.code),
  );
}

/** A page of messages (oldest → newest): the last `take`, or everything after a message id (polling/SSE). */
export async function messagesPage(
  ctx: Ctx,
  conversationId: string,
  opts: { after?: string | null; take?: number } = {},
) {
  const c = await conversationFor(ctx, conversationId);
  const after = opts.after
    ? await db.message.findFirst({ where: { id: opts.after, conversationId: c.id }, select: { createdAt: true } })
    : null;
  const rows = await db.message.findMany({
    where: { conversationId: c.id, ...(after ? { createdAt: { gt: after.createdAt } } : {}) },
    orderBy: { createdAt: after ? "asc" : "desc" },
    take: Math.min(opts.take ?? 60, 200),
    select: {
      id: true,
      authorId: true,
      author: { select: { name: true, role: true } },
      body: true,
      card: true,
      createdAt: true,
      editedAt: true,
      deletedAt: true,
      mentionUserIds: true,
      media: {
        where: { purgedAt: null, ...(ctx.role === "CLIENT" ? { visibility: { not: "HIDDEN" as const } } : {}) },
        select: { id: true },
      },
    },
  });
  const ordered = after ? rows : rows.reverse();
  // portal users only ever get the whitelist DTO (cards field by field, no roles, no internal ids)
  const messages: PortalMessageDTO[] = ordered.map((m) => toPortalMessage(m, ctx.userId));
  return {
    conversation: {
      id: c.id,
      kind: c.kind,
      projectId: c.projectId,
      project: { name: c.project.name, code: c.project.code },
    },
    messages:
      ctx.role === "CLIENT"
        ? messages
        : messages.map((m, k) => ({
            ...m,
            authorRole: ordered[k]!.author?.role ?? null,
            mentions: ordered[k]!.mentionUserIds,
          })),
  };
}

/** The project's conversation id of a kind, after the access check (pages and the portal). */
export async function conversationIdFor(ctx: Ctx, projectId: string, kind: "CLIENT" | "INTERNAL") {
  await assertAccess(ctx, projectId, kind);
  const c = await db.conversation.findUnique({ where: { projectId_kind: { projectId, kind } }, select: { id: true } });
  return c?.id ?? null;
}
