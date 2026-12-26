/**
 * Where a notification goes besides the bell. Web push is the only channel that sends today; WhatsApp is a no-op
 * until phase 2 (docs/modules/11 "Channels") so the provider can be added without touching the senders.
 */
import "server-only";
import { sendPush, type PushMessage } from "@/lib/push";

export interface NotificationChannel {
  name: "push" | "whatsapp";
  /** Returns how many devices or numbers got it. */
  send(userId: string, message: PushMessage): Promise<number>;
}

export const pushChannel: NotificationChannel = { name: "push", send: sendPush };
export const whatsappChannel: NotificationChannel = { name: "whatsapp", send: async () => 0 };
const CHANNELS = [pushChannel, whatsappChannel];

export async function deliver(userId: string, message: PushMessage): Promise<number> {
  const counts = await Promise.all(CHANNELS.map((c) => c.send(userId, message)));
  return counts.reduce((a, b) => a + b, 0);
}
