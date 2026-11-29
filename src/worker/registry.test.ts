import { describe, expect, it, vi } from "vitest";
import { JOBS, JOB_TZ, SCHEDULES } from "@/lib/jobs/names";

vi.mock("./handlers/heartbeat", () => ({ heartbeat: vi.fn() }));
vi.mock("./handlers/pdf-render", () => ({ pdfRender: vi.fn() }));
vi.mock("./handlers/estimates-expire", () => ({ estimatesExpire: vi.fn() }));
vi.mock("./handlers/quotations-expire", () => ({ quotationsExpire: vi.fn() }));
vi.mock("./handlers/attendance", () => ({
  attendancePingsSweep: vi.fn(),
  attendanceAutoClose: vi.fn(),
  attendanceMorningReminder: vi.fn(),
  attendanceMorningBoard: vi.fn(),
  attendanceChallengesPurge: vi.fn(),
}));

const { HANDLERS, registerAll } = await import("./registry");

describe("worker registry", () => {
  it("every handler is a known job", () => {
    const known = new Set<string>(Object.values(JOBS));
    for (const name of Object.keys(HANDLERS)) expect(known.has(name), name).toBe(true);
  });

  it("every schedule is a valid 5-field cron for a known job", () => {
    const known = new Set<string>(Object.values(JOBS));
    for (const [name, cron] of Object.entries(SCHEDULES)) {
      expect(known.has(name), name).toBe(true);
      expect(cron!.split(" ")).toHaveLength(5);
    }
  });

  it("creates the queue, registers the worker and schedules crons in Africa/Cairo", async () => {
    const boss = { createQueue: vi.fn(), work: vi.fn(), schedule: vi.fn() };
    const names = await registerAll(boss as never);
    expect(names).toContain("system.heartbeat");
    expect(boss.createQueue).toHaveBeenCalledWith("system.heartbeat");
    expect(boss.work).toHaveBeenCalledWith("system.heartbeat", expect.any(Function));
    expect(boss.schedule).toHaveBeenCalledWith("system.heartbeat", "* * * * *", {}, { tz: JOB_TZ });
    expect(JOB_TZ).toBe("Africa/Cairo");
  });
});
