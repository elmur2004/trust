import { z } from "zod";
import { requireCtx } from "@/lib/auth/session";
import { ok, route } from "@/lib/http/route";
import { completeVisitInput, zId } from "@/modules/crm/schema";
import { completeVisit } from "@/modules/crm/service";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/field/visits/:visitId {outcome, clientMutationId} — "تمت" from the phone, outbox-able: the same outcome
 * again is a 200 replay. Not requireFieldCtx: designers have visits too; the service checks whose visit it is.
 */
export const POST = route<{ visitId: string }>(async (req, { params }) => {
  const ctx = await requireCtx();
  const { visitId } = z.object({ visitId: zId }).parse(await params);
  const body = completeVisitInput.omit({ visitId: true }).parse(await req.json());
  const r = await completeVisit(ctx, { ...body, visitId });
  return ok(r, r.replay ? 200 : 201);
});
