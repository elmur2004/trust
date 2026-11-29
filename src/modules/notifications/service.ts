/**
 * In-app notifications (bell). Rows are written inside the caller's transaction; web push delivery is a worker job
 * (phase 5 onward). Keep titles short Arabic sentences; `url` opens the subject.
 */
import "server-only";
import type { Role } from "@/lib/auth/permissions";
import type { Tx } from "@/lib/db";

export interface NotificationInput {
  type: string; // "approval.requested", "approval.decided", …
  title: string;
  body?: string | null;
  url?: string | null;
  data?: Record<string, unknown>;
}

export async function notifyUsers(tx: Tx, userIds: string[], n: NotificationInput) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (ids.length === 0) return 0;
  await tx.notification.createMany({
    data: ids.map((userId) => ({
      userId,
      type: n.type,
      title: n.title,
      body: n.body ?? null,
      url: n.url ?? null,
      data: (n.data ?? undefined) as object | undefined,
    })),
  });
  return ids.length;
}

/** Every active user with one of the roles (optionally except the actor). */
export async function notifyRoles(tx: Tx, roles: Role[], n: NotificationInput, opts: { exceptUserId?: string } = {}) {
  const users = await tx.user.findMany({
    where: { role: { in: roles }, banned: false, ...(opts.exceptUserId ? { id: { not: opts.exceptUserId } } : {}) },
    select: { id: true },
  });
  return notifyUsers(
    tx,
    users.map((u) => u.id),
    n,
  );
}
