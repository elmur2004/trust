/** Chat reads: conversation lists with unread counts, and message pages (portal users get portal DTOs). */
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { idsMatching } from "@/lib/arabic-search";
import { can, LIST, scopedProjectWhere, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { Forbidden } from "@/lib/errors";
import { toPortalMessage, type PortalMessageDTO } from "@/modules/portal/dto.portal";
import { assertAccess, chatMembers, conversationFor } from "./service";
import { isEnded } from "@/modules/projects/status";
import { getSettings } from "@/modules/settings/service";

const OFFICE = ["OWNER", "MANAGER", "ACCOUNTANT"];

type Kinds = ("INTERNAL" | "CLIENT")[];

/** The chat kinds and projects this user may open (by role, like `assertAccess`). */
function openScope(ctx: Ctx) {
  const kinds: Kinds = (["INTERNAL", "CLIENT"] as const).filter(
    (k) =>
      can(ctx, k === "CLIENT" ? "chat.client" : "chat.internal", LIST) && (ctx.role !== "CLIENT" || k === "CLIENT"),
  );
  const projects: Prisma.ProjectWhereInput =
    // only owner/manager/accountant see every chat; everyone else needs the project (storekeepers: membership)
    OFFICE.includes(ctx.role)
      ? {}
      : ctx.role === "STOREKEEPER"
        ? { members: { some: { userId: ctx.userId } } }
        : ctx.role === "CLIENT"
          ? {
              ...scopedProjectWhere(ctx),
              clientId: ctx.clientId ?? "",
              // nothing from a locked project, not even a count
              portalLocks: {
                none: { releasedAt: null, OR: [{ overrideUntil: null }, { overrideUntil: { lt: new Date() } }] },
              },
            }
          : { AND: [scopedProjectWhere(ctx), { members: { some: { userId: ctx.userId } } }] };
  return { kinds, projects };
}

/** Unread messages per conversation: after the user's last read, by somebody else, not deleted. One grouped query. */
async function unreadRows(userId: string, conversationIds: string[]) {
  if (!conversationIds.length) return new Map<string, number>();
  const rows = await db.$queryRaw<{ id: string; n: number }[]>`
    SELECT m."conversationId" AS "id", count(*)::int AS "n"
    FROM "Message" m
    LEFT JOIN "ConversationMember" cm ON cm."conversationId" = m."conversationId" AND cm."userId" = ${userId}
    WHERE m."conversationId" = ANY(${conversationIds})
      AND m."authorId" IS DISTINCT FROM ${userId}
      AND m."deletedAt" IS NULL
      AND (cm."lastReadAt" IS NULL OR m."createdAt" > cm."lastReadAt")
    GROUP BY m."conversationId"`;
  return new Map(rows.map((r) => [r.id, r.n]));
}

/** The badges: unread per conversation and per project, and the total. Nothing for a role without chats. */
export async function unreadCounts(ctx: Ctx) {
  const { kinds, projects } = openScope(ctx);
  const convs = kinds.length
    ? await db.conversation.findMany({
        where: { kind: { in: kinds }, project: projects },
        select: { id: true, projectId: true },
      })
    : [];
  const unread = await unreadRows(
    ctx.userId,
    convs.map((c) => c.id),
  );
  const out = { total: 0, conversations: {} as Record<string, number>, projects: {} as Record<string, number> };
  for (const c of convs) {
    const n = unread.get(c.id);
    if (!n) continue;
    out.total += n;
    out.conversations[c.id] = n;
    out.projects[c.projectId] = (out.projects[c.projectId] ?? 0) + n;
  }
  return out;
}

/**
 * The conversations a staff/field user may open, newest activity first. A finished or cancelled project stays listed
 * only while something in it is unread. `q` searches the project's name or code and the client's name.
 */
export async function myConversations(ctx: Ctx, opts: { projectId?: string; q?: string } = {}) {
  // clients use the portal pages (lock-aware); roles without a chat permission (e.g. DESIGNER) see none
  if (ctx.role === "CLIENT") throw Forbidden();
  const { kinds, projects } = openScope(ctx);
  if (kinds.length === 0) throw Forbidden();
  const q = opts.q?.trim();
  const found = q
    ? await Promise.all([idsMatching("Project", q), idsMatching("Client", q)]).then(([p, c]) => ({
        OR: [{ id: { in: p } }, { clientId: { in: c } }],
      }))
    : {};
  const convs = await db.conversation.findMany({
    where: {
      kind: { in: kinds },
      project: { AND: [projects, found, opts.projectId ? { id: opts.projectId } : {}] },
    },
    select: {
      id: true,
      kind: true,
      members: { where: { userId: ctx.userId }, select: { muted: true } },
      project: { select: { id: true, name: true, code: true, status: true, client: { select: { name: true } } } },
      messages: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { body: true, card: true, createdAt: true, deletedAt: true, media: { select: { id: true }, take: 1 } },
      },
    },
  });
  const unread = await unreadRows(
    ctx.userId,
    convs.map((c) => c.id),
  );
  return convs
    .map((c) => {
      const last = c.messages[0];
      return {
        id: c.id,
        kind: c.kind,
        project: { id: c.project.id, name: c.project.name, code: c.project.code },
        ended: isEnded(c.project.status),
        clientName: c.project.client.name,
        muted: c.members[0]?.muted ?? false,
        unread: unread.get(c.id) ?? 0,
        last: last
          ? {
              text: last.deletedAt || last.card ? null : last.body,
              card: !last.deletedAt && !!last.card,
              file: !last.deletedAt && !last.card && !last.body && last.media.length > 0,
              at: last.createdAt.toISOString(),
            }
          : null,
      };
    })
    .filter((c) => !c.ended || c.unread > 0)
    .sort((a, b) => (b.last?.at ?? "").localeCompare(a.last?.at ?? "") || a.project.code.localeCompare(b.project.code));
}

const messageSelect = (role: Ctx["role"]) =>
  ({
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
      where: { purgedAt: null, ...(role === "CLIENT" ? { visibility: { not: "HIDDEN" as const } } : {}) },
      select: { id: true, mime: true, fileName: true, sizeBytes: true },
    },
  }) satisfies Prisma.MessageSelect;

/** Who has read up to when. Staff get names; a client only learns that somebody of the company saw it. */
async function readState(ctx: Ctx, conversationId: string, people: { id: string; name: string; role: string }[]) {
  const rows = await db.conversationMember.findMany({
    where: { conversationId, lastReadAt: { not: null }, userId: { not: ctx.userId } },
    select: { userId: true, lastReadAt: true },
  });
  const byId = new Map(people.map((p) => [p.id, p]));
  const reads = rows.flatMap((r) => {
    const p = byId.get(r.userId);
    return p ? [{ name: p.name, role: p.role, at: r.lastReadAt!.toISOString() }] : [];
  });
  if (ctx.role !== "CLIENT") return reads.map(({ name, at }) => ({ name: name as string | null, at }));
  const latest = reads
    .filter((r) => r.role !== "CLIENT")
    .map((r) => r.at)
    .sort()
    .at(-1);
  return latest ? [{ name: null as string | null, at: latest }] : [];
}

/**
 * A page of messages (oldest → newest): the last `take`, the `take` before a message (older history), everything
 * after one (polling/SSE), or one message again (`only`: an edit or delete of an old one). With it: who can be
 * mentioned, who has read, whether this user muted the chat and what they may do.
 */
export async function messagesPage(
  ctx: Ctx,
  conversationId: string,
  opts: { after?: string | null; before?: string | null; only?: string | null; take?: number } = {},
) {
  const c = await conversationFor(ctx, conversationId);
  const cursorId = opts.after ?? opts.before;
  const cursor = cursorId
    ? await db.message.findFirst({
        where: { id: cursorId, conversationId: c.id },
        select: { id: true, createdAt: true },
      })
    : null;
  const forward = !!(cursor && opts.after);
  const take = Math.min(opts.take ?? 60, 200);
  // (createdAt, id) keeps two messages of the same instant on the right side of the cursor
  const range: Prisma.MessageWhereInput = cursor
    ? {
        OR: [
          { createdAt: forward ? { gt: cursor.createdAt } : { lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, id: forward ? { gt: cursor.id } : { lt: cursor.id } },
        ],
      }
    : {};
  const rows = await db.message.findMany({
    where: { conversationId: c.id, ...(opts.only ? { id: opts.only } : range) },
    orderBy: [{ createdAt: forward ? "asc" : "desc" }, { id: forward ? "asc" : "desc" }],
    take: forward ? take : take + 1,
    select: messageSelect(ctx.role),
  });
  const hasMore = !forward && !opts.only && rows.length > take;
  const ordered = forward ? rows : rows.slice(0, take).reverse();
  // portal users only ever get the whitelist DTO (cards field by field, no roles, no internal ids)
  const messages: PortalMessageDTO[] = ordered.map((m) => toPortalMessage(m, ctx.userId));
  const people = await chatMembers(c);
  const [reads, me, settings] = await Promise.all([
    readState(ctx, c.id, people),
    db.conversationMember.findUnique({
      where: { conversationId_userId: { conversationId: c.id, userId: ctx.userId } },
      select: { muted: true },
    }),
    getSettings(db, ["chat.editWindowMinutes"]),
  ]);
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
    hasMore,
    members: people.filter((p) => p.id !== ctx.userId),
    reads,
    muted: me?.muted ?? false,
    me: {
      canModerate: can(ctx, "chat.moderate"),
      editWindowMs: Number(settings["chat.editWindowMinutes"]) * 60_000,
      name: people.find((x) => x.id === ctx.userId)?.name ?? "",
    },
    now: new Date().toISOString(),
  };
}

/** The project's conversation id of a kind, after the access check (pages and the portal). */
export async function conversationIdFor(ctx: Ctx, projectId: string, kind: "CLIENT" | "INTERNAL") {
  await assertAccess(ctx, projectId, kind);
  const c = await db.conversation.findUnique({ where: { projectId_kind: { projectId, kind } }, select: { id: true } });
  return c?.id ?? null;
}
