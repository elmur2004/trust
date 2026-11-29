import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { fieldTasksToday } from "@/modules/tasks/repo";

export const dynamic = "force-dynamic";

/** GET /api/v1/field/tasks/today — today's tasks per site the user is checked in at (phase 6 Q4). */
export const GET = route(async () => {
  const ctx = await requireFieldCtx();
  return ok(await fieldTasksToday(ctx));
});
