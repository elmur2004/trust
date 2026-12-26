/**
 * "Has this client paid for preparing an estimate?" (docs/modules/04-quotations-crm.md, phase-3 Q8). PAID unlocks for
 * good. Without the setting `crm.requirePaidEstimateQuotation` an unpaid preparation quotation only warns; with it,
 * starting an estimate for a client who has not paid is refused to everyone but the owner.
 */
import "server-only";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict } from "@/lib/errors";
import { getSettings } from "@/modules/settings/service";

export interface PrepStatus {
  state: "PAID" | "UNPAID" | "NONE";
  warn: boolean;
  blocked: boolean;
}

export async function prepStatusIn(client: Tx | typeof db, ctx: Ctx, clientId: string): Promise<PrepStatus> {
  const prep = { some: { service: { code: "ESTIMATE_PREP" } } };
  const quotes = await client.quotation.findMany({
    where: { clientId, status: { in: ["SENT", "ACCEPTED", "INVOICED"] }, replacedById: null, lines: prep },
    select: { status: true, total: true, invoices: { select: { status: true } } },
  });
  // a free preparation the client accepted has nothing to pay
  const paid = quotes.some(
    (q) => q.invoices.some((i) => i.status === "PAID") || (q.total.isZero() && q.status !== "SENT"),
  );
  const state = paid ? "PAID" : quotes.length ? "UNPAID" : "NONE";
  const s = await getSettings(client, ["crm.requirePaidEstimateQuotation"]);
  const gate = !!s["crm.requirePaidEstimateQuotation"];
  return {
    state,
    warn: state === "UNPAID" || (state === "NONE" && gate),
    blocked: gate && state !== "PAID" && ctx.role !== "OWNER",
  };
}

export async function estimatePrepStatus(ctx: Ctx, clientId: string) {
  assertCan(ctx, "estimate.edit");
  return prepStatusIn(db, ctx, clientId);
}

export async function assertPrepPaid(tx: Tx, ctx: Ctx, clientId: string) {
  if ((await prepStatusIn(tx, ctx, clientId)).blocked)
    throw Conflict("ESTIMATE_PREP_UNPAID", "العميل لسه ما دفعش تجهيز المقايسة");
}
