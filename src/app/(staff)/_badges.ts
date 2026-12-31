import { cache } from "react";
import type { Ctx } from "@/lib/auth/permissions";
import { inboxCounts } from "@/modules/approvals/repo";
import type { NavBadges } from "./_nav";

/** Work waiting for this user, by page key; read once per request (the layout and the launcher both show it). */
export const navBadges = cache(async (ctx: Ctx): Promise<NavBadges> => {
  const waiting = Object.values(await inboxCounts(ctx)).reduce((a, b) => a + b, 0);
  return { approvals: waiting };
});
