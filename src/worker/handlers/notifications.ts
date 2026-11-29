import { pruneNotifications, pushPending } from "@/modules/notifications/inbox";
import type { Handler } from "../registry";

/** notifications.push (every minute): unsent rows → web push (preferences respected; mandatory always). */
export const notificationsPush: Handler<"notifications.push"> = async () => {
  const r = await pushPending();
  if (r.claimed) console.log(`[notifications.push] ${r.sent}/${r.claimed} pushed`);
};

/** notifications.prune (03:30): old read rows and long-dead subscriptions. */
export const notificationsPrune: Handler<"notifications.prune"> = async () => {
  const r = await pruneNotifications();
  if (r.notifications || r.subscriptions) console.log("[notifications.prune]", r);
};
