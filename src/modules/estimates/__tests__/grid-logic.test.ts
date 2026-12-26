import { describe, expect, it } from "vitest";
import { moveId, planPaste, qtyCommit } from "../components/editor/grid-logic";

const ids = ["a", "b", "c"];

describe("pasting an Excel column", () => {
  it("keeps blank cells aligned with their lines", () => {
    expect(planPaste("10\r\n\r\n30\r\n", ids)).toEqual({
      rows: [
        { lineId: "a", qty: "10" },
        { lineId: "c", qty: "30" },
      ],
      dropped: 0,
    });
  });

  it("takes the first column, reads Arabic digits and counts what did not fit", () => {
    expect(planPaste("١٠\tx\n2\n3\n4\n\n5", ids)).toEqual({
      rows: [
        { lineId: "a", qty: "10" },
        { lineId: "b", qty: "2" },
        { lineId: "c", qty: "3" },
      ],
      dropped: 2,
    });
  });

  it("leaves a single value to the normal paste", () => {
    expect(planPaste("12\n", ids)).toBeNull();
  });
});

describe("saving a typed quantity", () => {
  it("saves a changed value however the field was left", () => {
    expect(qtyCommit("45", "40", null)).toEqual({ kind: "save", value: "45" });
  });

  it("does not send the same value twice while it is being saved", () => {
    expect(qtyCommit("45", "40", "45")).toEqual({ kind: "same" });
  });

  it("saves a return to the old value made while another one is in flight", () => {
    expect(qtyCommit("40", "40", "45")).toEqual({ kind: "save", value: "40" });
  });

  it("tries again after a failed save (nothing in flight)", () => {
    expect(qtyCommit("45", "40", null).kind).toBe("save");
  });

  it("treats the same number written differently as saved", () => {
    expect(qtyCommit("40.0", "40", null)).toEqual({ kind: "same" });
  });

  it("restores an emptied field and flags what is not a quantity", () => {
    expect(qtyCommit("", "40", null)).toEqual({ kind: "empty" });
    for (const bad of ["0", "abc", "-3", "1.2345"]) expect(qtyCommit(bad, "40", null)).toEqual({ kind: "invalid" });
  });
});

describe("moving a section", () => {
  it("swaps with the neighbour and stays put at the ends", () => {
    expect(moveId(ids, "b", -1)).toEqual(["b", "a", "c"]);
    expect(moveId(ids, "b", 1)).toEqual(["a", "c", "b"]);
    expect(moveId(ids, "a", -1)).toBeNull();
    expect(moveId(ids, "c", 1)).toBeNull();
  });
});
