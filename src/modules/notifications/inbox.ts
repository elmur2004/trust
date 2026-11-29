/**
 * The bell and preferences: a user reads and marks only their own rows; preferences are per group, and mandatory
 * groups can't be turned off. Push delivery is the worker's `notifications.push` (claims unsent rows each minute).
 */
import "server-only";
import { z } from "zod";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { Validation } from "@/lib/errors";
import { sendPush } from "@/lib/push";
import { groupOf, isMandatory, NOTIFICATION_GROUPS, safeNotificationUrl, type NotificationGroup } from "./events";

export async function myPreferences(ctx: Ctx) {
  const rows = await db.notificationPreference.findMany({ where: { userId: ctx.userId } });
  return NOTIFICATION_GROUPS.map((g) => {
    const r = rows.find((x) => x.type === g);
    return {
      group: g,
      mandatory: isMandatory(g),
      inApp: isMandatory(g) || (r?.inApp ?? true),
      push: isMandatory(g) || (r?.push ?? true),
    };
  });
}

export async function setPreference(ctx: Ctx, raw: unknown) {
  const i = z.object({ group: z.enum(NOTIFICATION_GROUPS), inApp: z.boolean(), push: z.boolean() }).parse(raw);
  if (isMandatory(i.group) && (!i.inApp || !i.push))
    throw Validation("الإشعارات دي إجبارية", [{ path: ["group"], message: "NOTIFICATION_MANDATORY" }]);
  await db.notificationPreference.upsert({
    where: { userId_type: { userId: ctx.userId, type: i.group } },
    update: { inApp: i.inApp, push: i.push },
    create: { userId: ctx.userId, type: i.group, inApp: i.inApp, push: i.push },
  });
  return { group: i.group };
}

/** The latest rows of groups the user keeps in-app (mandatory always), and the unread count of those. */
export async function myNotifications(ctx: Ctx, take = 30) {
  const prefs = await myPreferences(ctx);
  const hidden = prefs.filter((p) => !p.inApp).map((p) => p.group);
  const rows = await db.notification.findMany({
    where: { userId: ctx.userId },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, type: true, title: true, body: true, url: true, readAt: true, createdAt: true },
  });
  const visible = rows.filter((r) => !hidden.includes(groupOf(r.type)));
  return {
    unread: visible.filter((r) => !r.readAt).length,
    items: visible.slice(0, take).map((r) => ({
      id: r.id,
      group: groupOf(r.type),
      title: r.title,
      body: r.body,
      url: safeNotificationUrl(r.url),
      read: !!r.readAt,
      at: r.createdAt.toISOString(),
    })),
  };
}

export async function markRead(ctx: Ctx, raw: unknown) {
  const i = z
    .object({ ids: z.array(z.string().min(1).max(64)).max(200).optional(), all: z.boolean().optional() })
    .parse(raw);
  const r = await db.notification.updateMany({
    where: { userId: ctx.userId, readAt: null, ...(i.all ? {} : { id: { in: i.ids ?? [] } }) },
    data: { readAt: new Date() },
  });
  return { marked: r.count };
}

/**
 * Worker, every minute: claims unsent rows of the last 6 hours (SKIP LOCKED: two workers never send one twice) and
 * pushes them, unless the user turned push off for that (non-mandatory) group.
 */
export async function pushPending() {
  const rows = await db.$queryRaw<
    { id: string; userId: string; type: string; title: string; body: string | null; url: string | null }[]
  >`
    UPDATE "Notification" SET "pushedAt" = now()
    WHERE "id" IN (
      SELECT "id" FROM "Notification"
      WHERE "pushedAt" IS NULL AND "createdAt" > now() - interval '6 hours'
      ORDER BY "createdAt" LIMIT 500
      FOR UPDATE SKIP LOCKED)
    RETURNING "id", "userId", "type", "title", "body", "url"`;
  if (!rows.length) return { claimed: 0, sent: 0 };
  const userIds = [...new Set(rows.map((r) => r.userId))];
  // a deactivated account gets nothing on its phones (setActive also disables its subscriptions)
  const banned = new Set(
    (await db.user.findMany({ where: { id: { in: userIds }, banned: true }, select: { id: true } })).map((u) => u.id),
  );
  const prefs = await db.notificationPreference.findMany({
    where: { userId: { in: userIds }, push: false },
    select: { userId: true, type: true },
  });
  const off = new Set(prefs.map((p) => `${p.userId}|${p.type}`));
  let sent = 0;
  for (const r of rows) {
    if (banned.has(r.userId)) continue;
    const g: NotificationGroup = groupOf(r.type);
    if (!isMandatory(g) && off.has(`${r.userId}|${g}`)) continue;
    sent +=
      (await sendPush(r.userId, {
        title: r.title,
        body: r.body ?? undefined,
        url: safeNotificationUrl(r.url) ?? undefined,
        tag: r.type,
      }).catch(() => 0)) > 0
        ? 1
        : 0;
  }
  return { claimed: rows.length, sent };
}

/** Worker, 03:30: read notifications older than 180 days and subscriptions disabled for 30 days are removed. */
export async function pruneNotifications(now = new Date()) {
  const old = new Date(now.getTime() - 180 * 86_400_000);
  const dead = new Date(now.getTime() - 30 * 86_400_000);
  const [n, s] = await Promise.all([
    db.notification.deleteMany({ where: { readAt: { not: null, lt: old } } }),
    db.pushSubscription.deleteMany({ where: { disabledAt: { not: null, lt: dead } } }),
  ]);
  return { notifications: n.count, subscriptions: s.count };
}
