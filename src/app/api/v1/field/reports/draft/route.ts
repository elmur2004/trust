import { z } from "zod";
import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { reportDraft } from "@/modules/reports/repo";

export const dynamic = "force-dynamic";

/** GET /api/v1/field/reports/draft?projectId=…[&workDate=…] — the report form: tasks, issued materials, saved text. */
export const GET = route(async (req) => {
  const ctx = await requireFieldCtx();
  const u = new URL(req.url);
  const q = z
    .object({ projectId: z.string().min(1).max(64), workDate: z.iso.date().optional() })
    .parse({ projectId: u.searchParams.get("projectId"), workDate: u.searchParams.get("workDate") ?? undefined });
  return ok(await reportDraft(ctx, q.projectId, q.workDate));
});
