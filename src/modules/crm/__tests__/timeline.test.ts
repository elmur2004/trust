import { describe, expect, it } from "vitest";
import { describeActivity } from "../timeline";

const d = (type: string, body: string | null = null, data: Record<string, unknown> | null = null) =>
  describeActivity({ type, body, data });

describe("client timeline entries", () => {
  it("never shows an English code: unknown types and event codes become words or nothing", () => {
    expect(d("something_new").title).toBe("other");
    expect(d("event_on_lost", "quotation.sent").detail).toEqual({ kind: "event", key: "quotation.sent" });
    expect(d("stage_change", "visit.scheduled", { to: "VISIT" }).detail).toEqual({
      kind: "event",
      key: "visit.scheduled",
    });
    expect(d("stage_change", "something.unknown", { to: "VISIT" }).detail).toBeNull();
    expect(d("quotation.accepted").title).toBe("quotation_accepted");
  });
  it("shows the reason of a stage change, the lost reason included", () => {
    expect(d("stage_change", "راح لمكتب أرخص", { to: "LOST", lostReasonCode: "PRICE", manual: true })).toMatchObject({
      stage: "LOST",
      detail: { kind: "lost", reason: "PRICE", note: "راح لمكتب أرخص" },
    });
    expect(d("stage_change", "بدء التنفيذ: PRJ-2026-0001", { to: "EXECUTION" }).detail).toEqual({
      kind: "text",
      text: "بدء التنفيذ: PRJ-2026-0001",
    });
  });
  it("opens what the entry is about", () => {
    expect(d("quotation_sent", "Q-1", { quotationId: "q1" }).href).toBe("/quotations/q1");
    expect(d("estimate_sent", "x", { estimateId: "e1", versionId: "v1" }).href).toBe("/estimates/e1");
    expect(d("invoice_issued", "INV-1", { invoiceId: "i1" }).href).toBe("/finance/invoices/i1");
    expect(d("project", "x", { projectId: "p1" }).href).toBe("/projects/p1");
    expect(d("visit", "x", { visitId: "s1" }).visitId).toBe("s1");
    expect(d("stage_change", "visit.scheduled", { entityType: "Project", entityId: "p2" }).href).toBe("/projects/p2");
    expect(d("payment", null, { amount: "1500.00" })).toMatchObject({ amount: "1500.00", href: null });
  });
});
