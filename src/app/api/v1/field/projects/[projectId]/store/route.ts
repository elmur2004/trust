import { z } from "zod";
import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { incomingTransfers, purchaseRequests, storeRows, storeSummaryForProject } from "@/modules/inventory/repo";

export const dynamic = "force-dynamic";

const params = z.object({ projectId: z.string().min(1).max(64) });
const query = z.object({ filter: z.enum(["all", "over", "notReceived", "low"]).default("all") });

/** GET /api/v1/field/projects/:projectId/store — the site store: plan rows, incoming transfers, purchase requests. */
export const GET = route<{ projectId: string }>(async (req, { params: p }) => {
  const ctx = await requireFieldCtx();
  const { projectId } = params.parse(await p);
  const { filter } = query.parse(Object.fromEntries(new URL(req.url).searchParams));
  const summary = await storeSummaryForProject(ctx, projectId);
  const [rows, incoming, requests] = await Promise.all([
    storeRows(ctx, projectId, filter),
    incomingTransfers(ctx, projectId),
    purchaseRequests(ctx, projectId),
  ]);
  return ok({ ...summary, rows, incoming, requests });
});
