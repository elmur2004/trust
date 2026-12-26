import { describe, expect, it } from "vitest";
import { cairoTimeToUtc } from "@/lib/time";
import { detailMessage } from "../exception-text";
import { deriveDay, LEAVE_RESOLVABLE, monthTotals } from "../rules";

const schedule = { startTime: "09:00", endTime: "17:00", graceMinutes: 15, weekendDays: [5] };
const at = (hm: string) => cairoTimeToUtc("2026-12-20", hm);
const day = {
  workDate: "2026-12-20",
  schedule,
  sessions: [],
  punches: [],
  leave: null,
  holiday: false,
} as const;

describe("a day corrected by hand", () => {
  it("wins over missing punches and is marked MANUAL", () => {
    const r = deriveDay({
      ...day,
      sessions: [],
      punches: [{ at: at("08:55"), direction: "IN" }],
      manual: { inAt: at("09:00"), outAt: at("17:00") },
    });
    expect(r).toMatchObject({ status: "PRESENT", source: "MANUAL", workedMinutes: 480, lateMinutes: 0 });
  });

  it("an arrival only leaves the day incomplete unless a departure was recorded", () => {
    const r = deriveDay({ ...day, sessions: [], punches: [], manual: { inAt: at("10:00"), outAt: null } });
    expect(r).toMatchObject({ status: "INCOMPLETE", source: "MANUAL", lateMinutes: 60, lastOut: null });
    const s = deriveDay({
      ...day,
      sessions: [{ checkInAt: at("09:30"), checkOutAt: at("17:30") }],
      punches: [],
      manual: { inAt: at("09:00"), outAt: null },
    });
    expect(s).toMatchObject({ status: "PRESENT", workedMinutes: 510, lastOut: at("17:30") });
  });
});

describe("month totals", () => {
  it("counts days worked, on time, late, absences, leave, mission and travel", () => {
    const d = (status: string, lateMinutes = 0, travelMinutes = 0) => ({ status, lateMinutes, travelMinutes });
    expect(
      monthTotals([d("PRESENT", 0, 20), d("LATE", 40), d("INCOMPLETE"), d("ABSENT"), d("LEAVE"), d("MISSION"), null]),
    ).toEqual({ worked: 3, onTime: 1, late: 1, lateMinutes: 40, absent: 1, leave: 1, mission: 1, travelMinutes: 20 });
  });
});

describe("exceptions", () => {
  it("every fingerprint problem can be resolved as leave or mission", () => {
    for (const k of ["ABSENCE", "MISSING_IN", "MISSING_OUT", "OUT_WITHOUT_IN", "LATE_ARRIVAL", "EARLY_LEAVE"])
      expect(LEAVE_RESOLVABLE.has(k)).toBe(true);
  });

  it("a missed ping says it was missed and when it was sent, never '0 rejected attempts'", () => {
    const ping = { sentAt: "2026-12-20T10:00:00.000Z", respondedAt: null, attempts: 0 };
    expect(detailMessage("PING_MISSED", { status: "MISSED", attempts: 0 }, ping)).toEqual({
      key: "exceptions.pingMissed",
      values: {},
      times: { sent: ping.sentAt },
    });
    expect(detailMessage("PING_MISSED", { status: "FAILED", attempts: 2 }, { ...ping, attempts: 2 })).toMatchObject({
      key: "exceptions.pingFailed",
      values: { n: 2 },
    });
    expect(detailMessage("PING_LATE", null, { ...ping, respondedAt: "2026-12-20T10:20:00.000Z" })).toMatchObject({
      key: "exceptions.pingLate",
      times: { sent: ping.sentAt, answered: "2026-12-20T10:20:00.000Z" },
    });
    expect(detailMessage("LATE_ARRIVAL", { lateMinutes: 12 }, null)).toMatchObject({ key: "exceptions.lateBy" });
    expect(detailMessage("OUTSIDE_FENCE_ATTEMPT", { attempts: 3 }, null)).toMatchObject({
      key: "exceptions.attempts",
      values: { n: 3 },
    });
  });
});
