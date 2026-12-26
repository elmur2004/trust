/**
 * What a timeline row says and what it opens. Pure: the screen only translates. Stored types and event codes are
 * English; nothing of them may reach a person, so anything unknown becomes a general word or nothing.
 */
import { LOST_REASONS, type LostReasonCode } from "./stage";

export const EVENT_TYPES = [
  "created",
  "call",
  "note",
  "whatsapp",
  "meeting",
  "stage_change",
  "next_action",
  "next_action_done",
  "next_action_cleared",
  "visit",
  "visit_changed",
  "visit_done",
  "visit_cancelled",
  "quotation",
  "quotation_sent",
  "quotation_accepted",
  "quotation_rejected",
  "quotation_cancelled",
  "estimate",
  "estimate_sent",
  "estimate_accepted",
  "estimate_rejected",
  "project",
  "invoice_issued",
  "payment",
  "payment_void",
  "event_on_lost",
] as const;

const EVENTS = ["client.created", "visit.scheduled", "quotation.sent", "estimate.sent", "estimate.accepted"];
const CODE = /^[a-z_]+(\.[a-z_]+)+$/;

export type ActivityDetail =
  | { kind: "text"; text: string }
  | { kind: "event"; key: string }
  | { kind: "lost"; reason: LostReasonCode; note: string | null }
  | null;

export function describeActivity(a: { type: string; body: string | null; data: Record<string, unknown> | null }) {
  const data = a.data ?? {};
  const type = a.type.replaceAll(".", "_");
  const str = (k: string) => (typeof data[k] === "string" ? (data[k] as string) : null);
  const title = (EVENT_TYPES as readonly string[]).includes(type) ? type : "other";

  let detail: ActivityDetail = a.body ? { kind: "text", text: a.body } : null;
  const reason = str("lostReasonCode") as LostReasonCode | null;
  if (type === "stage_change" && reason && LOST_REASONS.includes(reason))
    detail = { kind: "lost", reason, note: a.body };
  else if (a.body && CODE.test(a.body)) detail = EVENTS.includes(a.body) ? { kind: "event", key: a.body } : null;

  const entity = (name: string) => (str("entityType") === name ? str("entityId") : null);
  const to = (base: string, id: string | null) => (id ? `${base}/${id}` : null);
  const invoice = to("/finance/invoices", str("invoiceId"));
  const href =
    (type === "invoice_issued" ? invoice : null) ??
    to("/quotations", str("quotationId") ?? entity("Quotation")) ??
    to("/estimates", str("estimateId")) ??
    to("/projects", str("projectId") ?? entity("Project")) ??
    invoice;

  return {
    title,
    stage: type === "stage_change" ? str("to") : null,
    detail,
    amount: type === "payment" || type === "payment_void" ? str("amount") : null,
    href,
    visitId: str("visitId") ?? entity("SiteVisit"),
  };
}
