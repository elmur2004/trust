/**
 * Web push subscriptions: any signed-in user can get notifications on the phone or computer they are using. One row
 * per browser (the endpoint is unique); signing in with another account on the same phone moves the row to them.
 */
import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { Validation } from "@/lib/errors";
import { sendPush } from "@/lib/push";

/** Real browser push services only (the worker POSTs to the endpoint: no internal hosts). */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /\.push\.services\.mozilla\.com$/,
  /\.notify\.windows\.com$/,
  /^web\.push\.apple\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
];

export const pushSubscriptionInput = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({ p256dh: z.string().min(10).max(500), auth: z.string().min(4).max(200) }),
  deviceId: z.string().min(1).max(64).optional().nullable(),
});
export const pushEndpointInput = z.object({ endpoint: z.string().url().max(2000) });

export async function subscribePush(ctx: Ctx, input: z.infer<typeof pushSubscriptionInput>) {
  const url = new URL(input.endpoint);
  if (url.protocol !== "https:" || !PUSH_HOSTS.some((h) => h.test(url.hostname)))
    throw Validation("عنوان الإشعارات مش مقبول", [{ message: "PUSH_ENDPOINT" }]);
  return db.$transaction(async (tx) => {
    const device = input.deviceId
      ? await tx.device.findFirst({
          where: { id: input.deviceId, userId: ctx.userId, revokedAt: null },
          select: { id: true },
        })
      : null;
    const prev = await tx.pushSubscription.findUnique({
      where: { endpoint: input.endpoint },
      select: { userId: true, disabledAt: true, p256dh: true, auth: true, deviceId: true, id: true },
    });
    // the app repeats this on every start: nothing to write (and nothing to audit) when it is already right
    if (
      prev &&
      prev.userId === ctx.userId &&
      !prev.disabledAt &&
      prev.p256dh === input.keys.p256dh &&
      prev.auth === input.keys.auth &&
      (!device || prev.deviceId === device.id)
    )
      return { subscriptionId: prev.id };
    const data = {
      userId: ctx.userId,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
      deviceId: device?.id ?? null,
      disabledAt: null,
      failCount: 0,
    };
    const row = await tx.pushSubscription.upsert({
      where: { endpoint: input.endpoint },
      update: data,
      create: { ...data, endpoint: input.endpoint },
      select: { id: true },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "device.register",
      entityType: "PushSubscription",
      entityId: row.id,
      after: { push: true, movedFrom: prev && prev.userId !== ctx.userId ? prev.userId : null },
    });
    return { subscriptionId: row.id };
  });
}

/** Turns this browser's notifications off (the user's own row only). */
export async function unsubscribePush(ctx: Ctx, endpoint: string) {
  await db.pushSubscription.updateMany({ where: { endpoint, userId: ctx.userId }, data: { disabledAt: new Date() } });
  return { ok: true };
}

/** A real push to the caller's own browsers; `sent` is how many push services accepted it (0 = it did not work). */
export async function testPush(ctx: Ctx) {
  const sent = await sendPush(ctx.userId, {
    title: "TRUST — تجربة",
    body: "الإشعارات شغالة على الجهاز ده",
    tag: "test",
  });
  return { sent };
}
