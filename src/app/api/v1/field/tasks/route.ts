import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { addSelfTask } from "@/modules/tasks/service";

export const dynamic = "force-dynamic";

/** POST /api/v1/field/tasks — the engineer adds a task for themselves on site (Q3). 201, 200 on replay. */
export const POST = route(async (req) => {
  const ctx = await requireFieldCtx();
  const r = await addSelfTask(ctx, await req.json());
  return ok(r, r.replay ? 200 : 201);
});
