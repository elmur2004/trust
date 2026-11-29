import { z } from "zod";
import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { confirmTransferIn } from "@/modules/inventory/service";

export const dynamic = "force-dynamic";

const body = z.object({ varianceReason: z.string().trim().max(500).optional().nullable() });

/** POST /api/v1/field/stock/transfers/:movementId/confirm — the receiving site confirms an incoming transfer. */
export const POST = route<{ movementId: string }>(async (req, { params }) => {
  const ctx = await requireFieldCtx();
  const { movementId } = z.object({ movementId: z.string().min(1).max(64) }).parse(await params);
  const b = body.parse(await req.json().catch(() => ({})));
  return ok(await confirmTransferIn(ctx, { movementId, varianceReason: b.varianceReason ?? null }));
});
