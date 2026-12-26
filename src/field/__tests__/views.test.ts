/** A copy kept from yesterday never shows as today (review ui-field#3), and what the queue says about tasks. */
import { describe, expect, it } from "vitest";
import { cairoTimeToUtc } from "@/lib/time";
import type { OutboxItem } from "../outbox/db";
import { draftView, queuedTaskChanges, todayView } from "../views";

const now = cairoTimeToUtc("2026-12-23", "08:00");
const today = {
  today: "2026-12-22",
  sites: [{ id: "a", morning: { status: "RUNNING", late: false }, mayPostMorning: true }],
  open: { sessionId: "s" },
  ping: { pingId: "p" },
  morning: { from: "07:00", to: "07:30", open: false },
  reportDue: true,
};

describe("today from the phone", () => {
  it("yesterday's copy shows today, without yesterday's session, ping or morning status", () => {
    const v = todayView(today, true, now);
    expect(v).toMatchObject({ stale: true, data: { today: "2026-12-23", open: null, ping: null, reportDue: false } });
    expect(v.data.sites[0]!.morning).toBeNull();
    expect(v.data.morning.open).toBe(true);
  });

  it("today's copy keeps the session; the morning window follows the phone's clock", () => {
    const v = todayView({ ...today, today: "2026-12-23" }, true, cairoTimeToUtc("2026-12-23", "13:00"));
    expect(v.stale).toBe(false);
    expect(v.data.open).toEqual(today.open);
    expect(v.data.morning.open).toBe(false);
  });

  it("a fresh answer is left as the server gave it", () => {
    const fresh = { ...today, today: "2026-12-23" };
    expect(todayView(fresh, false, now).data).toBe(fresh);
    // even with a phone clock that runs ahead
    expect(todayView(today, false, now)).toEqual({ data: today, stale: false });
  });
});

describe("the report draft from the phone", () => {
  const draft = {
    workDate: "2026-12-22",
    tasks: [{ id: "t" }],
    issued: [{ id: "m" }],
    requests: [],
    report: { status: "SUBMITTED" },
    hasSession: false,
    editable: false,
    open: true,
  };

  it("yesterday's draft becomes a blank one for today, still writable", () => {
    expect(draftView(draft, undefined, true, now)).toMatchObject({
      workDate: "2026-12-23",
      tasks: [],
      issued: [],
      report: null,
      hasSession: true,
      editable: true,
      open: false,
    });
  });

  it("a report asked for by date stays that date", () => {
    expect(draftView(draft, "2026-12-22", true, now).workDate).toBe("2026-12-22");
  });

  it("a fresh answer is untouched", () => {
    expect(draftView(draft, undefined, false, now)).toBe(draft);
  });
});

it("tasks with work still on the phone, and the ticks it carries", () => {
  const item = (url: string, body: Record<string, unknown>, status: OutboxItem["status"] = "pending") =>
    ({ url, body, status }) as OutboxItem;
  const q = queuedTaskChanges([
    item("/api/v1/field/tasks/t1", { op: "check", index: 0, done: true }),
    item("/api/v1/field/tasks/t1", { op: "check", index: 0, done: false }),
    item("/api/v1/field/tasks/t2", { op: "complete" }),
    item("/api/v1/field/tasks/t3", { op: "complete" }, "failed"),
    item("/api/v1/field/tasks", { title: "x" }),
  ]);
  expect(q.pending).toEqual(["t1", "t2"]);
  expect(q.ticks).toEqual({ "t1:0": false });
});
