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
import { invoiceOpenAmount } from "@/lib/money";
import { sendPush } from "@/lib/push";
import { notifyUsers } from "@/modules/notifications/service";
import { activeLock, assertPortalOpen } from "@/modules/portal/lock";
import { getSetting, getSettings } from "@/modules/settings/service";
import { staffMayOpenChat, type ChatKind } from "./access";

const OFFICE = ["OWNER", "MANAGER", "ACCOUNTANT"] as const;

export type Kind = ChatKind;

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
  if (!(await staffMayOpenChat(ctx, projectId, kind))) throw Forbidden();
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

export const MAX_ATTACHMENTS = 5;

const sendInput = z.object({
  conversationId: z.string().min(1).max(64),
  body: z.string().trim().max(4000).optional().nullable(),
  attachmentIds: z.array(z.string().min(1).max(64)).max(MAX_ATTACHMENTS).default([]),
  mentionUserIds: z.array(z.string().min(1).max(64)).max(20).default([]),
  clientMutationId: z.string().uuid(),
  /** Earlier ids of this same draft whose answer never came back (the text or files may have arrived). */
  retryOf: z.array(z.string().uuid()).max(10).default([]),
});

/**
 * Send a message (idempotent by clientMutationId) with up to five of the sender's own uploads for this project
 * (photos or documents; a client only in their own chat, which `conversationFor` closes while the portal is locked).
 * The bell rows (the office for a client's message, mentioned people) are written in the same transaction; the
 * push goes out after it.
 */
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
  // what an earlier, unconfirmed send already delivered is not posted a second time
  const earlier = i.retryOf.length
    ? await db.message.findMany({
        where: { clientMutationId: { in: i.retryOf }, authorId: ctx.userId, conversationId: c.id },
        select: { id: true, body: true, media: { select: { id: true } } },
        orderBy: { createdAt: "asc" },
      })
    : [];
  const arrived = new Set(earlier.flatMap((m) => m.media.map((x) => x.id)));
  const ids = [...new Set(i.attachmentIds)].filter((x) => !arrived.has(x));
  const textArrived = !!i.body && earlier.some((m) => m.body === i.body);
  const body = textArrived ? null : i.body || null;
  const last = earlier.at(-1);
  if (last && !body && ids.length === 0) return { messageId: last.id, replay: true };
  if (!body && ids.length === 0) throw Validation("الرسالة فاضية", [{ path: ["body"], message: "MESSAGE_EMPTY" }]);
  const people = await chatMembers(c);
  const wanted = new Set(textArrived ? [] : i.mentionUserIds);
  const mentions = people
    .filter((p) => wanted.has(p.id) && p.id !== ctx.userId)
    .map((p) => p.id)
    .sort();
  const out = await db.$transaction(async (tx) => {
    const m = await tx.message.create({
      data: {
        conversationId: c.id,
        authorId: ctx.userId,
        body,
        mentionUserIds: mentions,
        clientMutationId: i.clientMutationId,
      },
      select: { id: true },
    });
    if (ids.length) {
      const media = await tx.mediaAsset.findMany({
        where: { id: { in: ids } },
        select: { id: true, uploadedById: true, projectId: true, kind: true, messageId: true },
      });
      if (media.length !== ids.length) throw NotFound("المرفق");
      for (const a of media) {
        const kind = a.kind === "PHOTO" || a.kind === "DOCUMENT";
        if (a.uploadedById !== ctx.userId || a.projectId !== c.projectId || !kind || a.messageId)
          throw Validation("المرفق مش صالح", [{ message: "ATTACHMENT_INVALID" }]);
        await tx.mediaAsset.update({ where: { id: a.id }, data: { messageId: m.id } });
      }
    }
    await touchMember(tx, c.id, ctx.userId);
    await clearChatNotifications(tx, ctx.userId, c);
    const office = await writeNotifications(tx, ctx, c, m.id, body || "ملف مرفق", mentions, people);
    return { messageId: m.id, office };
  });
  void pushNewMessage(ctx, c, body || "", [...mentions, ...out.office]).catch(() => undefined);
  return { messageId: out.messageId, replay: false };
}

type Conv = { id: string; kind: Kind; projectId: string; project: { name: string; clientId: string } };

/**
 * Everyone who may open the chat now: the office, and the project members whose current role the chat's kind allows.
 * The one list for mentions, bell rows and pushes: a membership left over from an old role gives nothing.
 */
export async function chatMembers(c: { kind: Kind; projectId: string }) {
  const roles =
    c.kind === "CLIENT" ? (["SITE_ENGINEER", "CLIENT"] as const) : (["SITE_ENGINEER", "STOREKEEPER"] as const);
  return db.user.findMany({
    where: {
      banned: false,
      OR: [
        { role: { in: [...OFFICE] } },
        // a cancelled project leaves the engineer's phone and the client's portal (the session does the same)
        {
          role: { in: roles.filter((r) => r !== "STOREKEEPER") },
          projectMembers: { some: { projectId: c.projectId, project: { status: { not: "CANCELLED" } } } },
        },
        ...(c.kind === "INTERNAL"
          ? [{ role: "STOREKEEPER" as const, projectMembers: { some: { projectId: c.projectId } } }]
          : []),
      ],
    },
    select: { id: true, name: true, role: true },
    orderBy: { name: "asc" },
  });
}

const chatUrl = (conversationId: string) => `/chats/${conversationId}`;

/** The addresses a chat's bell rows carry: the office one, and the project one a client's rows use. */
const chatUrls = (c: { id: string; projectId: string }) => [chatUrl(c.id), `/projects/${c.projectId}/chat`];

async function clearChatNotifications(tx: Tx, userId: string, c: { id: string; projectId: string }) {
  await tx.notification.updateMany({
    where: { userId, readAt: null, type: { startsWith: "chat." }, url: { in: chatUrls(c) } },
    data: { readAt: new Date() },
  });
}

/**
 * Bell rows, one per chat until it is read (never one per message): the office when the client writes, and whoever
 * is mentioned. They are stored as already pushed: `pushNewMessage` pushes at once, so the worker must not repeat it.
 * Returns the office users a client's message concerns (they are pushed too).
 */
async function writeNotifications(
  tx: Tx,
  ctx: Ctx,
  c: Conv,
  messageId: string,
  text: string,
  mentions: string[],
  people: { id: string; name: string; role: string }[],
) {
  const office =
    ctx.role === "CLIENT" ? people.filter((p) => (OFFICE as readonly string[]).includes(p.role)).map((p) => p.id) : [];
  if (!office.length && !mentions.length) return office;
  // two messages at once must not both find "no unread row" and write two
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`chat-notify:${c.id}`}))`;
  const locked = c.kind === "CLIENT" && !!(await activeLock(c.projectId));
  const author = people.find((p) => p.id === ctx.userId)?.name ?? "";
  const rows = [
    ...mentions.map((userId) => ({
      userId,
      type: "chat.mention",
      title: `${author} عمل لك منشن في شات ${c.project.name}`,
    })),
    ...office
      .filter((id) => !mentions.includes(id))
      .map((userId) => ({ userId, type: "chat.client_message", title: `رسالة من العميل — ${c.project.name}` })),
  ];
  for (const r of rows) {
    const isClient = people.find((p) => p.id === r.userId)?.role === "CLIENT";
    if (isClient && locked) continue;
    const url = isClient ? `/projects/${c.projectId}/chat` : chatUrl(c.id);
    const open = await tx.notification.findFirst({
      where: { userId: r.userId, type: r.type, url, readAt: null },
      select: { id: true },
    });
    if (open) continue;
    await tx.notification.create({
      data: { ...r, url, body: text.slice(0, 120), data: { messageId }, pushedAt: new Date() },
    });
  }
  return office;
}

async function touchMember(tx: Tx | typeof db, conversationId: string, userId: string) {
  const now = new Date();
  await tx.conversationMember.upsert({
    where: { conversationId_userId: { conversationId, userId } },
    update: { lastReadAt: now, lastSeenAt: now },
    create: { conversationId, userId, lastReadAt: now, lastSeenAt: now },
  });
}

/**
 * Read up to now (also marks the user live on the chat: no push while recent). When there was something new to read,
 * open threads are told over the stream so "شافها" appears at once.
 */
export async function markRead(ctx: Ctx, conversationId: string) {
  const c = await conversationFor(ctx, conversationId);
  await db.$transaction(async (tx) => {
    const me = await tx.conversationMember.findUnique({
      where: { conversationId_userId: { conversationId: c.id, userId: ctx.userId } },
      select: { lastReadAt: true },
    });
    const fresh = await tx.message.findFirst({
      where: { conversationId: c.id, createdAt: { gt: me?.lastReadAt ?? new Date(0) }, NOT: { authorId: ctx.userId } },
      select: { id: true },
    });
    await touchMember(tx, c.id, ctx.userId);
    await clearChatNotifications(tx, ctx.userId, c);
    // the chat channel carries ids only; `read` tells the threads to re-read the read state, not the messages
    if (fresh)
      await tx.$executeRaw`SELECT pg_notify('chat_message', ${JSON.stringify({ conversationId: c.id, read: "1" })})`;
  });
  return { ok: true };
}

/** A muted chat sends this user no push; its messages still count as unread. */
export async function setMuted(ctx: Ctx, raw: unknown) {
  const i = z.object({ conversationId: z.string().min(1).max(64), muted: z.boolean() }).parse(raw);
  const c = await conversationFor(ctx, i.conversationId);
  await db.conversationMember.upsert({
    where: { conversationId_userId: { conversationId: c.id, userId: ctx.userId } },
    update: { muted: i.muted },
    create: { conversationId: c.id, userId: ctx.userId, muted: i.muted },
  });
  return { muted: i.muted };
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

const deleteInput = z.object({
  messageId: z.string().min(1).max(64),
  reason: z.string().trim().max(300).optional().nullable(),
});

/**
 * The author deletes within the window; owner/manager remove any non-card message, with a reason when it is someone
 * else's. A deleted message is a tombstone, and its text leaves the bell rows too.
 */
export async function deleteMessage(ctx: Ctx, raw: unknown) {
  const { messageId, reason } = deleteInput.parse(raw);
  return db.$transaction(async (tx) => {
    const m = await lockMessage(tx, messageId);
    await conversationFor(ctx, m.conversationId);
    if (m.deletedAt) return { messageId, replay: true };
    if (m.card) throw Forbidden();
    const own = m.authorId === ctx.userId;
    const moderator = can(ctx, "chat.moderate");
    if (!own && !moderator) throw Forbidden();
    if (own && !moderator) await assertWindow(tx, m.createdAt);
    if (!own && (reason?.length ?? 0) < 3)
      throw Validation("اكتب سبب المسح", [{ path: ["reason"], message: "REASON_REQUIRED" }]);
    // the tombstone is final (DB guard), so the text goes in the same update
    await tx.message.update({ where: { id: m.id }, data: { deletedAt: new Date(), body: null } });
    await tx.notification.updateMany({
      where: { type: { startsWith: "chat." }, data: { path: ["messageId"], equals: m.id } },
      data: { body: null },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "chat.delete",
      entityType: "Message",
      entityId: m.id,
      after: { authorId: m.authorId, reason: own ? null : reason },
    });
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
 * Push to the people who should hear (Q16): the project's site team (and its client for the client chat), mentioned
 * users, and the office for a client's message — not the author, not someone live on the chat in the last minute,
 * not someone who muted it or turned chat push off (or whose office turned it off by default).
 */
async function pushNewMessage(ctx: Ctx, c: Conv, body: string, extra: string[]) {
  const people = await chatMembers(c);
  const site = people.filter((p) => !(OFFICE as readonly string[]).includes(p.role)).map((p) => p.id);
  const wanted = new Set([...site, ...extra]);
  const users = people.filter((p) => wanted.has(p.id));
  const ids = users.map((u) => u.id);
  const [quiet, chosen, defaults] = await Promise.all([
    db.conversationMember.findMany({
      where: { conversationId: c.id, OR: [{ lastSeenAt: { gt: new Date(Date.now() - 60_000) } }, { muted: true }] },
      select: { userId: true },
    }),
    db.notificationPreference.findMany({
      where: { userId: { in: ids }, type: "chat" },
      select: { userId: true, push: true },
    }),
    getSetting(db, "notifications.defaults"),
  ]);
  // the person's own choice, else the office's default for chat
  const push = new Map(chosen.map((r) => [r.userId, r.push]));
  const off = ids.filter((id) => !(push.get(id) ?? defaults.chat?.push ?? true));
  const skip = new Set([ctx.userId, ...quiet.map((r) => r.userId), ...off]);
  // a locked client gets nothing from the project until the portal opens again
  const clientLocked = c.kind === "CLIENT" && !!(await activeLock(c.projectId));
  for (const u of users) {
    if (skip.has(u.id)) continue;
    if (u.role === "CLIENT" && clientLocked) continue;
    const url =
      u.role === "CLIENT"
        ? `/portal/${c.projectId}/chat`
        : u.role === "SITE_ENGINEER" || u.role === "STOREKEEPER"
          ? `/field/chat/${c.id}`
          : chatUrl(c.id);
    await sendPush(u.id, {
      title: c.project.name,
      body: body.slice(0, 120) || "رسالة جديدة",
      url,
      tag: `chat:${c.id}`,
    });
  }
}

/**
 * "طلب سداد" in the client chat (M12): the open amount of an issued invoice, and the client is told. Runs inside the
 * caller's transaction; the caller checks the permission.
 */
export async function postPaymentRequest(tx: Tx, actorId: string, invoiceId: string) {
  const inv = await tx.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      projectId: true,
      status: true,
      number: true,
      total: true,
      paidAmount: true,
      client: { select: { portalUserId: true } },
    },
  });
  if (!inv) throw NotFound("الفاتورة");
  if (!inv.projectId || (inv.status !== "ISSUED" && inv.status !== "PARTIALLY_PAID"))
    throw Validation("اختار فاتورة مفتوحة لمشروع", [{ path: ["invoiceId"], message: "INVOICE_NOT_OPEN" }]);
  const open = invoiceOpenAmount(inv.total, inv.paidAmount).toFixed(2);
  const msg = await postCardInTx(tx, inv.projectId, "CLIENT", actorId, {
    type: "invoice_request",
    invoiceNumber: inv.number,
    open,
  });
  const members = await tx.projectMember.findMany({
    where: { projectId: inv.projectId, role: "CLIENT" },
    select: { userId: true },
  });
  const locked = await activeLock(inv.projectId);
  if (!locked)
    await notifyUsers(tx, [...members.map((m) => m.userId), inv.client.portalUserId ?? ""], {
      type: "invoice.payment_request",
      title: `طلب سداد الفاتورة ${inv.number}`,
      url: `/projects/${inv.projectId}/chat`,
    });
  await audit(tx, {
    actorId,
    action: "invoice.requestPayment",
    entityType: "Invoice",
    entityId: invoiceId,
    after: { open, messageId: msg.id },
  });
  return { messageId: msg.id };
}
