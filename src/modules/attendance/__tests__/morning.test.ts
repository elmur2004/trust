/** When the morning reminder and the silent-site board are due, from the window in Settings. */
import { describe, expect, it } from "vitest";
import { cairoTimeToUtc } from "@/lib/time";
import { morningDue } from "../rules";

const day = "2026-03-10";
const due = (time: string, from = "07:00", to = "07:30") => {
  const r = morningDue(cairoTimeToUtc(day, time), { from, to });
  return [r.reminder, r.board];
};

describe("morningDue", () => {
  it("with the default window: reminder from 06:55, board from 07:35", () => {
    expect(due("06:50")).toEqual([false, false]);
    expect(due("06:55")).toEqual([true, false]);
    expect(due("07:30")).toEqual([true, false]);
    expect(due("07:35")).toEqual([false, true]);
  });

  it("a late or restarted worker still posts the board that day; the reminder is pointless after it", () => {
    expect(due("15:00")).toEqual([false, true]);
    expect(due("23:55")).toEqual([false, true]);
  });

  it("follows a moved window", () => {
    expect(due("07:35", "08:00", "09:00")).toEqual([false, false]);
    expect(due("07:55", "08:00", "09:00")).toEqual([true, false]);
    expect(due("09:05", "08:00", "09:00")).toEqual([false, true]);
  });

  it("stays inside the day at either end of the clock", () => {
    expect(due("00:00", "00:02", "00:30")).toEqual([true, false]);
    expect(due("23:55", "23:00", "23:58")).toEqual([false, true]);
  });

  it("names the Cairo day", () => {
    expect(morningDue(cairoTimeToUtc(day, "00:30"), { from: "07:00", to: "07:30" }).workDate).toBe(day);
  });
});
