import { describe, expect, it } from "vitest";
import { cairoTimeToUtc, lateMinutes, workDateOf } from "./time";

describe("time (Africa/Cairo)", () => {
  it("23:30 UTC is already the next work date in Cairo", () => {
    expect(workDateOf(new Date("2026-11-27T23:30:00Z"))).toBe("2026-11-28");
  });

  it("09:00 Cairo in winter (UTC+2) is 07:00 UTC", () => {
    expect(cairoTimeToUtc("2026-12-01", "09:00").toISOString()).toBe("2026-12-01T07:00:00.000Z");
  });

  it("09:00 Cairo in summer DST (UTC+3) is 06:00 UTC", () => {
    expect(cairoTimeToUtc("2026-07-01", "09:00").toISOString()).toBe("2026-07-01T06:00:00.000Z");
  });

  it("late minutes respect grace", () => {
    expect(lateMinutes(new Date("2026-12-01T07:14:00Z"), "2026-12-01", "09:00", 15)).toBe(0);
    expect(lateMinutes(new Date("2026-12-01T07:20:00Z"), "2026-12-01", "09:00", 15)).toBe(20);
  });
});
