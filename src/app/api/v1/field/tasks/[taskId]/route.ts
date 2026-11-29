import { z } from "zod";
import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { fieldTask } from "@/modules/tasks/service";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/field/tasks/:taskId — { op: start | complete | block | reopen, clientMutationId, … }. Outbox-able:
 * repeating the same op is a 200 replay; photos are their own earlier outbox items (409 PHOTO_NOT_UPLOADED until
 * they arrive).
 */
export const POST = route<{ taskId: string }>(async (req, { params }) => {
  const ctx = await requireFieldCtx();
  const { taskId } = z.object({ taskId: z.string().min(1).max(64) }).parse(await params);
  const r = await fieldTask(ctx, taskId, await req.json());
  return ok(r, r.replay ? 200 : 201);
});
