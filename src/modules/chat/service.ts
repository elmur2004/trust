/**
 * Project chats (docs/modules/10-chat-media.md "Chats"; defaults docs/plans/phase-7.md Q14–Q17): two conversations
 * per project (CLIENT, INTERNAL). Access follows the membership rule, not member rows: office roles (owner, manager,
 * accountant) see both; site engineers of the project see both; storekeepers who are members see INTERNAL; the
 * project's client sees CLIENT only, and nothing while the portal is locked. Messages are never deleted (tombstone).
 */
import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { assertCan, can, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, Forbidden, NotFound, Validation } from "@/lib/errors";
import { sendPush } from "@/lib/push";
import { activeLock, assertPortalOpen } from "@/modules/portal/lock";
import { getSettings } from "@/modules/settings/service";

const OFFICE = ["OWNER", "MANAGER", "ACCOUNTANT"] as const;
const isOffice = (ctx: Ctx) => (OFFICE as readonly string[]).includes(ctx.role);

export type Kind = "CLIENT" | "INTERNAL";

/** Loads a conversation and enforces the membership rule (and the portal lock for clients). */
export async function conversationFor(ctx: Ctx, conversationId: string) {
  const c = await db.conversation.findUnique({
    where: { id: conversationId },
    select: { id: true, kind: true, projectId: true, project: { select: { clientId: true, name: true, code: true } } },
  });
  if (!c) throw NotFound("المحادثة");
  await assertAccess(ctx, c.projectId, c.kind, c.project.clientId);
  return c;
}

export async function assertAccess(ctx: Ctx, projectId: string, kind: Kind, projectClientId?: string) {
  if (ctx.role === "CLIENT") {
    if (kind !== "CLIENT") throw Forbidden();
    assertCan(ctx, "chat.client", { projectId });
    const clientId =
      projectClientId ??
      (await db.project.findUniqueOrThrow({ where: { id: projectId }, select: { clientId: true } })).clientId;
    if (clientId !== ctx.clientId) throw Forbidden();
    await assertPortalOpen(projectId);
    return;
  }
  assertCan(ctx, kind === "CLIENT" ? "chat.client" : "chat.internal", { projectId });
  if (isOffice(ctx)) return;
  if (ctx.role === "STOREKEEPER") {
    // storekeepers are unscoped elsewhere, but a chat is for the site's team only
    const m = await db.projectMember.findFirst({ where: { projectId, userId: ctx.userId }, select: { userId: true } });
    if (!m) throw Forbidden();
  }
}

/** The project's two conversations, created on first use (and for every new project). */
export async function ensureConversations(tx: Tx, projectId: string) {
  for (const kind of ["CLIENT", "INTERNAL"] as const)
    await tx.conversation.upsert({
      where: { projectId_kind: { projectId, kind } },
      update: {},
      create: { projectId, kind },
      select: { id: true },
    });
}

/** A system card (photos published, invoice request, payment received, change order) inside the caller's tx. */
export async function postCardInTx(
  tx: Tx,
  projectId: string,
  kind: Kind,
  actorId: string,
  card: Record<string, unknown>,
  body?: string | null,
) {
  const conv = await tx.conversation.upsert({
    where: { projectId_kind: { projectId, kind } },
    update: {},
    create: { projectId, kind },
    select: { id: true },
  });
  return tx.message.create({
    data: { conversationId: conv.id, authorId: actorId, body: body ?? null, card: card as object },
    select: { id: true },
  });
}

const sendInput = z.object({
  conversationId: z.string().min(1).max(64),
  body: z.string().trim().max(4000).optional().nullable(),
  attachmentIds: z.array(z.string().min(1).max(64)).max(10).default([]),
  mentionUserIds: z.array(z.string().min(1).max(64)).max(20).default([]),
  clientMutationId: z.string().uuid(),
});

/** Send a message (idempotent by clientMutationId). Staff may attach their own site photos. */
export async function sendMessage(ctx: Ctx, raw: unknown) {
  const i = sendInput.parse(raw);
  const c = await conversationFor(ctx, i.conversationId);
  const prev = await db.message.findUnique({
    where: { clientMutationId: i.clientMutationId },
    select: { id: true, authorId: true },
  });
  if (prev) {
    if (prev.authorId !== ctx.userId) throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم قبل كده");
    return { messageId: prev.id, replay: true };
  }
  if (!i.body && i.attachmentIds.length === 0)
    throw Validation("الرسالة فاضية", [{ path: ["body"], message: "MESSAGE_EMPTY" }]);
  if (i.attachmentIds.length && ctx.role === "CLIENT") throw Forbidden(); // phase 7 Q17: clients send text
  const mentions = await allowedMentions(c, [...new Set(i.mentionUserIds)]);
  const msg = await db.$transaction(async (tx) => {
    const m = await tx.message.create({
      data: {
        conversationId: c.id,
        authorId: ctx.userId,
        body: i.body ?? null,
        mentionUserIds: mentions,
        clientMutationId: i.clientMutationId,
      },
      select: { id: true },
    });
    if (i.attachmentIds.length) {
      const media = await tx.mediaAsset.findMany({
        where: { id: { in: i.attachmentIds } },
        select: { id: true, uploadedById: true, projectId: true, kind: true, messageId: true },
      });
      if (media.length !== new Set(i.attachmentIds).size) throw NotFound("المرفق");
      for (const a of media) {
        if (a.uploadedById !== ctx.userId || a.projectId !== c.projectId || a.kind !== "PHOTO" || a.messageId)
          throw Validation("المرفق مش صالح", [{ message: "ATTACHMENT_INVALID" }]);
        await tx.mediaAsset.update({ where: { id: a.id }, data: { messageId: m.id } });
      }
    }
    await touchMember(tx, c.id, ctx.userId);
    return m;
  });
  void pushNewMessage(ctx, c, msg.id, i.body ?? "", mentions).catch(() => undefined);
  return { messageId: msg.id, replay: false };
}

async function touchMember(tx: Tx | typeof db, conversationId: string, userId: string) {
  const now = new Date();
  await tx.conversationMember.upsert({
    where: { conversationId_userId: { conversationId, userId } },
    update: { lastReadAt: now, lastSeenAt: now },
    create: { conversationId, userId, lastReadAt: now, lastSeenAt: now },
  });
}

/** Read up to now (also marks the user live on the chat: no push while recent). */
export async function markRead(ctx: Ctx, conversationId: string) {
  const c = await conversationFor(ctx, conversationId);
  await touchMember(db, c.id, ctx.userId);
  return { ok: true };
}

/** SSE heartbeat: the user is looking at the chat. */
export async function markSeen(ctx: Ctx, conversationId: string) {
  await db.conversationMember.upsert({
    where: { conversationId_userId: { conversationId, userId: ctx.userId } },
    update: { lastSeenAt: new Date() },
    create: { conversationId, userId: ctx.userId, lastSeenAt: new Date() },
  });
}

const editInput = z.object({ messageId: z.string().min(1).max(64), body: z.string().trim().min(1).max(4000) });

/** The author edits within `chat.editWindowMinutes`; system cards never change. */
export async function editMessage(ctx: Ctx, raw: unknown) {
  const i = editInput.parse(raw);
  return db.$transaction(async (tx) => {
    const m = await lockMessage(tx, i.messageId);
    await conversationFor(ctx, m.conversationId);
    if (m.authorId !== ctx.userId || m.card || m.deletedAt) throw Forbidden();
    await assertWindow(tx, m.createdAt);
    await tx.message.update({ where: { id: m.id }, data: { body: i.body, editedAt: new Date() } });
    await audit(tx, { actorId: ctx.userId, action: "chat.edit", entityType: "Message", entityId: m.id });
    return { messageId: m.id };
  });
}

/** The author deletes within the window; owner/manager moderate any non-card message. A deleted message is a tombstone. */
export async function deleteMessage(ctx: Ctx, raw: unknown) {
  const { messageId } = z.object({ messageId: z.string().min(1).max(64) }).parse(raw);
  return db.$transaction(async (tx) => {
    const m = await lockMessage(tx, messageId);
    await conversationFor(ctx, m.conversationId);
    if (m.deletedAt) return { messageId, replay: true };
    if (m.card) throw Forbidden();
    const own = m.authorId === ctx.userId;
    if (!own && !can(ctx, "chat.moderate")) throw Forbidden();
    if (own && !can(ctx, "chat.moderate")) await assertWindow(tx, m.createdAt);
    // the tombstone is final (DB guard), so the text goes in the same update
    await tx.message.update({ where: { id: m.id }, data: { deletedAt: new Date(), body: null } });
    await audit(tx, { actorId: ctx.userId, action: "chat.delete", entityType: "Message", entityId: m.id });
    return { messageId, replay: false };
  });
}

async function lockMessage(tx: Tx, messageId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Message" WHERE "id" = ${messageId} FOR UPDATE`;
  if (!rows[0]) throw NotFound("الرسالة");
  return tx.message.findUniqueOrThrow({
    where: { id: messageId },
    select: { id: true, conversationId: true, authorId: true, card: true, deletedAt: true, createdAt: true },
  });
}

async function assertWindow(tx: Tx, createdAt: Date) {
  const s = await getSettings(tx, ["chat.editWindowMinutes"]);
  if (Date.now() - createdAt.getTime() > Number(s["chat.editWindowMinutes"]) * 60_000)
    throw Conflict("EDIT_WINDOW", "عدّى وقت التعديل على الرسالة دي");
}

/**
 * Push to the people who should hear (Q16): the project's site team (and its client for the client chat) plus
 * mentioned users — not the author, not someone live on the chat in the last minute, not a muted member.
 */
/** Mentioned users who may open this chat: office roles, or project members whose role the chat kind allows. */
async function allowedMentions(c: { kind: Kind; projectId: string }, ids: string[]) {
  if (!ids.length) return [];
  const users = await db.user.findMany({
    where: { id: { in: ids }, banned: false },
    select: { id: true, role: true, projectMembers: { where: { projectId: c.projectId }, select: { userId: true } } },
  });
  const roles = c.kind === "CLIENT" ? ["SITE_ENGINEER", "CLIENT"] : ["SITE_ENGINEER", "STOREKEEPER"];
  return users
    .filter(
      (u) => ["OWNER", "MANAGER", "ACCOUNTANT"].includes(u.role) || (roles.includes(u.role) && u.projectMembers.length),
    )
    .map((u) => u.id)
    .sort();
}

async function pushNewMessage(
  ctx: Ctx,
  c: { id: string; kind: Kind; projectId: string; project: { name: string } },
  messageId: string,
  body: string,
  mentions: string[],
) {
  const members = await db.projectMember.findMany({
    where: {
      projectId: c.projectId,
      role: c.kind === "CLIENT" ? { in: ["SITE_ENGINEER", "CLIENT"] } : { in: ["SITE_ENGINEER", "STOREKEEPER"] },
    },
    select: { userId: true, user: { select: { role: true } } },
  });
  const recent = await db.conversationMember.findMany({
    where: { conversationId: c.id, OR: [{ lastSeenAt: { gt: new Date(Date.now() - 60_000) } }, { muted: true }] },
    select: { userId: true },
  });
  const skip = new Set([ctx.userId, ...recent.map((r) => r.userId)]);
  // a locked client gets nothing from the project until the portal opens again
  const clientLocked = c.kind === "CLIENT" && !!(await activeLock(c.projectId));
  const users = await db.user.findMany({
    where: { id: { in: [...new Set([...members.map((m) => m.userId), ...mentions])] }, banned: false },
    select: { id: true, role: true },
  });
  for (const u of users) {
    if (skip.has(u.id)) continue;
    if (u.role === "CLIENT" && (c.kind === "INTERNAL" || clientLocked)) continue;
    const url =
      u.role === "CLIENT"
        ? `/portal/${c.projectId}/chat`
        : u.role === "SITE_ENGINEER" || u.role === "STOREKEEPER"
          ? `/field/chat/${c.id}`
          : `/projects/${c.projectId}/chat`;
    await sendPush(u.id, {
      title: c.project.name,
      body: body.slice(0, 120) || "رسالة جديدة",
      url,
      tag: `chat:${c.id}`,
    });
  }
  void messageId;
}
