import type { Ctx } from "@/lib/auth/permissions";
import { requireCtx } from "@/lib/auth/session";
import { ok, route } from "@/lib/http/route";
import { markRead, myNotifications } from "@/modules/notifications/inbox";
import { assertPortalOpen } from "@/modules/portal/lock";

/** A client whose project is locked sees nothing but the invoice card (423 here too, like chat and media). */
async function portalOpen(ctx: Ctx) {
  if (ctx.role === "CLIENT") for (const projectId of ctx.projectIds ?? []) await assertPortalOpen(projectId);
}

export const dynamic = "force-dynamic";

/** GET /api/notifications — the bell: own rows only. */
export const GET = route(async () => {
  const ctx = await requireCtx();
  await portalOpen(ctx);
  return ok(await myNotifications(ctx));
});

/** POST /api/notifications — { ids } or { all: true }: mark own rows read. */
export const POST = route(async (req) => {
  const ctx = await requireCtx();
  await portalOpen(ctx);
  return ok(await markRead(ctx, await req.json()));
});
