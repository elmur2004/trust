/**
 * Web push (VAPID). Keys come from VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT; without them nothing is
 * sent (dev). Tests swap the sender with `setPushSender`. A 404/410 from the push service disables the subscription.
 */
import "server-only";
import { sendNotification, setVapidDetails } from "web-push";
import { db } from "@/lib/db";

export interface PushMessage {
  title: string;
  body?: string;
  url?: string;
  tag?: string;
  requireInteraction?: boolean;
}

type Sender = (
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: string,
) => Promise<{ statusCode: number }>;

let configured = false;
const defaultSender: Sender = async (sub, payload) => {
  if (!configured) {
    const pub = process.env.VAPID_PUBLIC_KEY;
    const priv = process.env.VAPID_PRIVATE_KEY;
    if (!pub || !priv) return { statusCode: 0 };
    setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:admin@trust.invalid", pub, priv);
    configured = true;
  }
  const r = await sendNotification(
    { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
    payload,
    {
      TTL: 60 * 30,
      urgency: "high",
    },
  );
  return { statusCode: r.statusCode };
};

let sender: Sender = defaultSender;
export const setPushSender = (s: Sender | null) => {
  sender = s ?? defaultSender;
};

export const pushConfigured = () => !!process.env.VAPID_PUBLIC_KEY && !!process.env.VAPID_PRIVATE_KEY;

/** Sends to every live subscription of a user; returns how many accepted it. */
export async function sendPush(userId: string, msg: PushMessage): Promise<number> {
  const subs = await db.pushSubscription.findMany({
    where: { userId, disabledAt: null },
    select: { id: true, endpoint: true, p256dh: true, auth: true },
  });
  let ok = 0;
  for (const s of subs) {
    try {
      const r = await sender(s, JSON.stringify(msg));
      if (r.statusCode >= 200 && r.statusCode < 300) {
        ok += 1;
        await db.pushSubscription.update({ where: { id: s.id }, data: { lastOkAt: new Date(), failCount: 0 } });
      }
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      await db.pushSubscription.update({
        where: { id: s.id },
        data: code === 404 || code === 410 ? { disabledAt: new Date() } : { failCount: { increment: 1 } },
      });
    }
  }
  return ok;
}
