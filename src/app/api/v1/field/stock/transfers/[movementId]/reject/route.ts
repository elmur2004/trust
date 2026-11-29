import { z } from "zod";
import { requireFieldCtx } from "@/lib/auth/field";
import { ok, route } from "@/lib/http/route";
import { rejectTransferIn } from "@/modules/inventory/service";

export const dynamic = "force-dynamic";

const body = z.object({ reason: z.string().trim().min(3).max(500) });

/** POST /api/v1/field/stock/transfers/:movementId/reject — refuse an incoming transfer (the goods go back). */
export const POST = route<{ movementId: string }>(async (req, { params }) => {
  const ctx = await requireFieldCtx();
  const { movementId } = z.object({ movementId: z.string().min(1).max(64) }).parse(await params);
  const b = body.parse(await req.json());
  return ok(await rejectTransferIn(ctx, { movementId, reason: b.reason }));
});
