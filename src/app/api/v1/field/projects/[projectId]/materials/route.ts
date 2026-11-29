import { z } from "zod";
import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { materialOptions } from "@/modules/inventory/repo";

export const dynamic = "force-dynamic";

const params = z.object({ projectId: z.string().min(1).max(64) });

/** GET /api/v1/field/projects/:projectId/materials?q= — plan materials (no q) or a catalog search, with units. */
export const GET = route<{ projectId: string }>(async (req, { params: p }) => {
  const ctx = await requireFieldCtx();
  const { projectId } = params.parse(await p);
  const q = z
    .string()
    .max(100)
    .optional()
    .parse(new URL(req.url).searchParams.get("q") ?? undefined);
  return ok(await materialOptions(ctx, projectId, q));
});
