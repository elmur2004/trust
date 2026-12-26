/**
 * The bell and preferences: a user reads and marks only their own rows; preferences are per group, and mandatory
 * groups can't be turned off. Push delivery is the worker's `notifications.push` (claims unsent rows each minute).
 */
import "server-only";
import { z } from "zod";
import type { Ctx, Role } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { Validation } from "@/lib/errors";
import { getSetting } from "@/modules/settings/service";
import { deliver } from "./channels";
import { groupOf, groupsFor, isMandatory, NOTIFICATION_GROUPS, type NotificationGroup } from "./events";
import { hrefForRole } from "./links";

export async function myPreferences(ctx: Ctx) {
  const rows = await db.notificationPreference.findMany({ where: { userId: ctx.userId } });
  const defaults = await getSetting(db, "notifications.defaults");
  return groupsFor(ctx.role).map((g) => {
    const r = rows.find((x) => x.type === g) ?? defaults[g];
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
      url: hrefForRole(ctx.role, r.url),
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
  const users = await db.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, banned: true, role: true },
  });
  const banned = new Set(users.filter((u) => u.banned).map((u) => u.id));
  const roleOf = new Map(users.map((u) => [u.id, u.role as Role]));
  const prefs = await db.notificationPreference.findMany({
    where: { userId: { in: userIds } },
    select: { userId: true, type: true, push: true },
  });
  const chosen = new Map(prefs.map((p) => [`${p.userId}|${p.type}`, p.push]));
  const defaults = await getSetting(db, "notifications.defaults");
  let sent = 0;
  for (const r of rows) {
    if (banned.has(r.userId)) continue;
    const g: NotificationGroup = groupOf(r.type);
    if (!isMandatory(g) && !(chosen.get(`${r.userId}|${g}`) ?? defaults[g]?.push ?? true)) continue;
    sent +=
      (await deliver(r.userId, {
        title: r.title,
        body: r.body ?? undefined,
        url: hrefForRole(roleOf.get(r.userId)!, r.url) ?? undefined,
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
