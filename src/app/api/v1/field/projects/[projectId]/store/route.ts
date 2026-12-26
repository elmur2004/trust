import { z } from "zod";
import { requireFieldCtx } from "@/lib/auth/field";
import { can } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { ok, route } from "@/lib/http/route";
import {
  incomingTransfers,
  materialOptions,
  movementHistory,
  purchaseRequests,
  storeRows,
  storeSummaryForProject,
} from "@/modules/inventory/repo";
import { getSettings } from "@/modules/settings/service";

export const dynamic = "force-dynamic";

const params = z.object({ projectId: z.string().min(1).max(64) });
const query = z.object({ filter: z.enum(["all", "over", "notReceived", "low"]).default("all") });

/**
 * GET /api/v1/field/projects/:projectId/store — everything the phone needs for one site and keeps for when there is no
 * signal: plan rows, incoming transfers, purchase requests, the last movements (quantities only), the materials with
 * their units and on-hand, and which proofs a movement needs.
 */
export const GET = route<{ projectId: string }>(async (req, { params: p }) => {
  const ctx = await requireFieldCtx();
  const { projectId } = params.parse(await p);
  const { filter } = query.parse(Object.fromEntries(new URL(req.url).searchParams));
  const summary = await storeSummaryForProject(ctx, projectId);
  const [rows, incoming, requests, history, materials, s] = await Promise.all([
    storeRows(ctx, projectId, filter),
    incomingTransfers(ctx, projectId),
    // whoever moves stock between sites follows every request; the others list only their own
    purchaseRequests(ctx, projectId, { ownClosedOnly: !can(ctx, "stock.transfer") }),
    movementHistory(ctx, projectId),
    materialOptions(ctx, projectId),
    getSettings(db, ["inventory.requireReceiptPhoto", "inventory.requireSignature"]),
  ]);
  return ok({
    ...summary,
    rows,
    incoming,
    requests,
    // quantities only on site, whoever is asking
    movements: history.rows.map((m) => ({ ...m, totalCost: null, canReverse: false })),
    materials,
    evidence: { photo: s["inventory.requireReceiptPhoto"], signature: s["inventory.requireSignature"] },
  });
});
