import { describe, expect, it } from "vitest";
import { splitNote, joinNote } from "@/modules/custody/note";
import { allocationOrder } from "../order";
import { noopPaymentProvider } from "../provider";
import { overrideRange } from "../rules";

describe("finance rules", () => {
  it("'allow until' starts tomorrow: today is refused", () => {
    expect(overrideRange("2026-12-31", 30)).toEqual({ min: "2027-01-01", max: "2027-01-30" });
  });

  it("the locked invoice is paid first, then the oldest due", () => {
    const row = (id: string, due: string | null) => ({
      id,
      number: id,
      issueDate: null,
      dueDate: due ? new Date(due) : null,
    });
    const rows = [row("none", null), row("new", "2026-03-01"), row("old", "2026-01-01")];
    expect(allocationOrder(rows, new Set()).map((r) => r.id)).toEqual(["old", "new", "none"]);
    expect(allocationOrder(rows, new Set(["new"])).map((r) => r.id)).toEqual(["new", "old", "none"]);
  });

  it("online payment is not wired yet", async () => {
    await expect(
      noopPaymentProvider.createCheckout({
        invoiceId: "i",
        amount: "10.00",
        clientName: "x",
        clientPhone: null,
        returnUrl: "/",
      }),
    ).resolves.toEqual({ status: "UNAVAILABLE" });
  });

  it("a spend's note and why there is no receipt come apart again", () => {
    for (const [note, reason] of [
      ["رمل — وأسمنت", "توكتوك"],
      ["", "توكتوك"],
      ["رمل", ""],
    ] as const)
      expect(splitNote(joinNote(note, reason))).toEqual({ note, noReceiptReason: reason });
  });
});
