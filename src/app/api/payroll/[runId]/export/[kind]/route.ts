import { z } from "zod";
import { requireCtx } from "@/lib/auth/session";
import { route } from "@/lib/http/route";
import { EXPORT_KINDS, exportRun } from "@/modules/payroll/export";

export const dynamic = "force-dynamic";

/** GET /api/payroll/:runId/export/:kind — summary | bank | cash | journal (xlsx), after the owner's approval. */
export const GET = route<{ runId: string; kind: string }>(async (_req, { params }) => {
  const ctx = await requireCtx();
  const p = z.object({ runId: z.string().min(1).max(64), kind: z.enum(EXPORT_KINDS) }).parse(await params);
  const { filename, buf } = await exportRun(ctx, p.runId, p.kind);
  return new Response(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "private, no-store",
    },
  });
});
