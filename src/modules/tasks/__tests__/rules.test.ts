import { describe, expect, it } from "vitest";
import { itemProgressPct, qtyAboveExpected } from "@/lib/money";
import {
  canMove,
  formatRecurrence,
  occursOn,
  parseRecurrence,
  reportFlags,
  type FlagInput,
  mergeChecklist,
  takesTasks,
  nextOccurrence,
  readChecklist,
} from "../rules";

const base: FlagInput = {
  status: "SUBMITTED",
  isLate: false,
  tasks: [{ status: "DONE", expectedQty: "40", doneQty: "40", addedBySelf: false }],
  photos: [{ pHash: "ffffffffffffffff", takenAt: new Date("2026-11-29T08:00:00Z") }],
  earlierHashes: ["0000000000000000"],
  hammingLimit: 6,
  overQtyFactor: "1.2",
  sessions: [{ from: new Date("2026-11-29T06:00:00Z"), to: new Date("2026-11-29T14:00:00Z") }],
  attendanceFlagged: false,
};

describe("task transitions", () => {
  it("allows the field flow and reopening, never leaves CANCELLED", () => {
    expect(canMove("TODO", "IN_PROGRESS")).toBe(true);
    expect(canMove("IN_PROGRESS", "DONE")).toBe(true);
    expect(canMove("BLOCKED", "IN_PROGRESS")).toBe(true);
    expect(canMove("DONE", "IN_PROGRESS")).toBe(true);
    expect(canMove("DONE", "CANCELLED")).toBe(false);
    expect(canMove("CANCELLED", "TODO")).toBe(false);
  });
});

describe("recurrence", () => {
  it("parses DAILY and WEEKLY day lists, refuses anything else", () => {
    expect(parseRecurrence("DAILY")).toEqual({ kind: "DAILY" });
    expect(parseRecurrence("WEEKLY:4,0,2,2")).toEqual({ kind: "WEEKLY", days: [0, 2, 4] });
    expect(parseRecurrence("WEEKLY:7")).toBeNull();
    expect(parseRecurrence("MONTHLY")).toBeNull();
    expect(formatRecurrence({ kind: "WEEKLY", days: [1, 3] })).toBe("WEEKLY:1,3");
  });

  it("occurs inside its period on the listed weekdays only", () => {
    // 2026-11-29 is a Sunday (0)
    const t = { recurrence: "WEEKLY:0,2", startsOn: "2026-11-01", endsOn: "2026-12-31" };
    expect(occursOn(t, "2026-11-29")).toBe(true);
    expect(occursOn(t, "2026-11-30")).toBe(false);
    expect(occursOn(t, "2026-12-01")).toBe(true);
    expect(occursOn({ ...t, endsOn: "2026-11-28" }, "2026-11-29")).toBe(false);
    expect(occursOn({ ...t, recurrence: "DAILY", startsOn: "2026-11-30" }, "2026-11-29")).toBe(false);
  });
});

describe("report flags", () => {
  it("a clean report has no flags", () => {
    expect(reportFlags(base)).toEqual([]);
  });

  it("flags incomplete, blocked, late, attendance, over quantity, duplicates, outside-session photos and self-added tasks", () => {
    const f = reportFlags({
      ...base,
      status: "INCOMPLETE",
      isLate: true,
      attendanceFlagged: true,
      tasks: [
        { status: "DONE", expectedQty: "40", doneQty: "48.001", addedBySelf: false },
        { status: "BLOCKED", expectedQty: null, doneQty: null, addedBySelf: true },
      ],
      photos: [
        { pHash: "0000000000000001", takenAt: new Date("2026-11-29T08:00:00Z") },
        { pHash: null, takenAt: new Date("2026-11-29T20:00:00Z") },
      ],
    });
    expect(f).toEqual([
      "INCOMPLETE",
      "BLOCKED_TASK",
      "LATE",
      "ATTENDANCE_FLAG",
      "OVER_QTY",
      "DUPLICATE_PHOTO",
      "PHOTO_OUTSIDE_SESSION",
      "SELF_ADDED_TASK",
    ]);
  });

  it("exactly expected × 1.2 is not over; photos within 30 minutes of the session are fine", () => {
    expect(
      reportFlags({
        ...base,
        tasks: [{ status: "DONE", expectedQty: "40", doneQty: "48", addedBySelf: false }],
        photos: [{ pHash: null, takenAt: new Date("2026-11-29T14:29:00Z") }],
      }),
    ).toEqual([]);
  });
});

describe("money helpers for tasks", () => {
  it("over-quantity comparison and capped item progress", () => {
    expect(qtyAboveExpected("48.001", "40", "1.2")).toBe(true);
    expect(qtyAboveExpected("48", "40", "1.2")).toBe(false);
    expect(itemProgressPct(["10", "15.5"], "40")!.toString()).toBe("63.8");
    expect(itemProgressPct(["50"], "40")!.toString()).toBe("100");
    expect(itemProgressPct(["5"], "0")).toBeNull();
  });
});

describe("checklist and next run", () => {
  it("keeps the tick of a line that keeps its words and ignores anything malformed", () => {
    const old = readChecklist([{ text: "أ", done: true }, { text: "ب" }, "x", null]);
    expect(old).toEqual([
      { text: "أ", done: true },
      { text: "ب", done: false },
    ]);
    expect(mergeChecklist(old, ["ج", "أ"])).toEqual([
      { text: "ج", done: false },
      { text: "أ", done: true },
    ]);
    expect(readChecklist(null)).toEqual([]);
  });

  it("finds the next day a template runs, or none once it ended", () => {
    // 2026-12-23 is a Wednesday; 6 = Saturday
    const weekly = { recurrence: "WEEKLY:6", startsOn: "2026-12-01", endsOn: null };
    expect(nextOccurrence(weekly, "2026-12-23")).toBe("2026-12-26");
    expect(nextOccurrence({ ...weekly, recurrence: "DAILY", startsOn: "2027-01-05" }, "2026-12-23")).toBe("2027-01-05");
    expect(nextOccurrence({ ...weekly, endsOn: "2026-12-25" }, "2026-12-23")).toBeNull();
  });
});

describe("takesTasks", () => {
  it("only a planned or running project takes new or changed tasks", () => {
    expect(["PLANNED", "ACTIVE", "ON_HOLD", "HANDED_OVER", "CLOSED", "CANCELLED"].filter(takesTasks)).toEqual([
      "PLANNED",
      "ACTIVE",
    ]);
  });
});
