import { describe, expect, it } from "vitest";
import { haversineM, type GeoSample } from "@/lib/geo";
import { cairoTimeToUtc, workDateOf } from "@/lib/time";
import {
  deriveDay,
  evaluateCheck,
  normalizePunches,
  pingStatusFor,
  planPings,
  punchProblems,
  weekdayOf,
} from "../rules";

// Villa El Shorouk site
const SITE = { lat: 30.144621, lng: 31.628371 };
const NOW = Date.UTC(2026, 10, 29, 7, 0, 0); // 09:00 Cairo (winter, UTC+2)

/** A point `m` metres north of the site. */
const north = (m: number) => ({ lat: SITE.lat + m / 111_195, lng: SITE.lng });
const sample = (p: { lat: number; lng: number }, accuracy: number, ageS = 2, jitter = 0): GeoSample => ({
  lat: p.lat + jitter * 1e-6,
  lng: p.lng + jitter * 1e-6,
  accuracy,
  timestamp: NOW - ageS * 1000,
});
const five = (p: { lat: number; lng: number }, accuracy: number) =>
  [0, 1, 2, 3, 4].map((k) => sample(p, accuracy + k, 2 + k, k));

const base = { site: SITE, radiusM: 100, serverNowMs: NOW, maxAccuracyM: 100, knownDevice: true };

describe("geofence decision (acceptance)", () => {
  it("haversine matches the local metre scale in Cairo", () => {
    expect(Math.round(haversineM(SITE, north(100)))).toBe(100);
  });

  it("inside the radius passes", () => {
    const r = evaluateCheck({ ...base, samples: five(north(60), 8) });
    expect(r.result).toBe("PASSED");
    expect(r.reasons).toEqual([]);
  });

  it("101 m outside with accuracy 10 fails (radius + min(accuracy, 50))", () => {
    const r = evaluateCheck({ ...base, samples: five(north(100 + 10 + 101), 10) });
    expect(r.result).toBe("REJECTED");
    expect(r.reasons).toContain("OUTSIDE_FENCE");
    expect(r.outsideByM).toBeGreaterThanOrEqual(100);
  });

  it("accuracy allowance is capped at 50 m", () => {
    expect(evaluateCheck({ ...base, samples: [sample(north(149), 80)] }).reasons).not.toContain("OUTSIDE_FENCE");
    expect(evaluateCheck({ ...base, samples: [sample(north(151), 80)] }).reasons).toContain("OUTSIDE_FENCE");
  });

  it("accuracy 150 fails", () => {
    const r = evaluateCheck({ ...base, samples: [sample(SITE, 150)] });
    expect(r.result).toBe("REJECTED");
    expect(r.reasons).toEqual(["POOR_ACCURACY"]);
  });

  it("stale samples (> 30 s) or future ones are refused", () => {
    expect(evaluateCheck({ ...base, samples: [sample(SITE, 5, 31)] }).reasons).toEqual(["NO_FRESH_SAMPLE"]);
    expect(evaluateCheck({ ...base, samples: [{ ...sample(SITE, 5), timestamp: NOW + 60_000 }] }).reasons).toEqual([
      "NO_FRESH_SAMPLE",
    ]);
  });

  it("jitter, speed and a new device only flag", () => {
    const frozen = [0, 1, 2, 3, 4].map((k) => sample(SITE, 12, 2 + k));
    expect(evaluateCheck({ ...base, samples: frozen }).result).toBe("FLAGGED");
    expect(evaluateCheck({ ...base, samples: frozen }).reasons).toEqual(["JITTER_SUSPECT"]);
    expect(evaluateCheck({ ...base, samples: [sample(SITE, 1)] }).reasons).toContain("JITTER_SUSPECT");
    // 100 km away 10 minutes ago = 600 km/h
    const prev = { lat: SITE.lat + 0.9, lng: SITE.lng, at: NOW - 10 * 60_000 };
    expect(evaluateCheck({ ...base, samples: five(SITE, 8), previous: prev }).reasons).toEqual(["SPEED_SUSPECT"]);
    expect(evaluateCheck({ ...base, samples: five(SITE, 8), knownDevice: false }).reasons).toEqual(["NEW_DEVICE"]);
  });
});

describe("pings", () => {
  const start = Date.UTC(2026, 10, 29, 6, 0); // 08:00 Cairo
  const end = Date.UTC(2026, 10, 29, 14, 0); // 16:00 Cairo

  it("plans N times inside [start+45m, end−30m], ≥ 60 min apart, for any random source", () => {
    for (const r of [() => 0, () => 0.999, Math.random]) {
      for (const n of [2, 3, 4]) {
        const t = planPings(start, end, n, r);
        expect(t.length).toBe(n);
        expect(t[0]!).toBeGreaterThanOrEqual(start + 45 * 60_000);
        expect(t.at(-1)!).toBeLessThanOrEqual(end - 30 * 60_000);
        for (let k = 1; k < t.length; k++) expect(t[k]! - t[k - 1]!).toBeGreaterThanOrEqual(60 * 60_000);
      }
    }
    expect(planPings(start, start + 60 * 60_000, 3)).toEqual([]);
  });

  it("response window: ≤ 10 min OK, ≤ 30 LATE, else MISSED", () => {
    const sent = NOW;
    expect(pingStatusFor(sent, sent + 9 * 60_000, 10, 30)).toBe("OK");
    expect(pingStatusFor(sent, sent + 25 * 60_000, 10, 30)).toBe("LATE");
    expect(pingStatusFor(sent, sent + 31 * 60_000, 10, 30)).toBe("MISSED");
    expect(pingStatusFor(sent, null, 10, 30)).toBe("MISSED");
  });
});

describe("work date and AttendanceDay", () => {
  const schedule = { startTime: "08:00", endTime: "16:00", graceMinutes: 15, weekendDays: [5] };

  it("work date is Cairo's, across DST", () => {
    // 23:30 UTC on 2026-04-30 is 02:30 next day in Cairo summer time (UTC+3)
    expect(workDateOf(new Date(Date.UTC(2026, 3, 30, 23, 30)))).toBe("2026-05-01");
    // 21:59 UTC in winter (UTC+2) is still the same day
    expect(workDateOf(new Date(Date.UTC(2026, 10, 29, 21, 59)))).toBe("2026-11-29");
    expect(cairoTimeToUtc("2026-07-15", "08:00").toISOString()).toBe("2026-07-15T05:00:00.000Z");
    expect(cairoTimeToUtc("2026-12-15", "08:00").toISOString()).toBe("2026-12-15T06:00:00.000Z");
    expect(weekdayOf("2026-11-27")).toBe(5); // a Friday
  });

  it("present, late beyond grace, early leave, travel between sites", () => {
    const d = "2026-11-29";
    const at = (hhmm: string) => cairoTimeToUtc(d, hhmm);
    const day = deriveDay({
      workDate: d,
      schedule,
      sessions: [
        { checkInAt: at("08:20"), checkOutAt: at("12:00") },
        { checkInAt: at("12:40"), checkOutAt: at("15:30") },
      ],
      punches: [],
      leave: null,
      holiday: false,
    });
    expect(day).toMatchObject({
      status: "LATE",
      lateMinutes: 20,
      earlyLeaveMinutes: 30,
      travelMinutes: 40,
      source: "FIELD",
    });
    expect(day.workedMinutes).toBe(220 + 170);
    const ontime = deriveDay({
      workDate: d,
      schedule,
      sessions: [{ checkInAt: at("08:10"), checkOutAt: at("16:05") }],
      punches: [],
      leave: null,
      holiday: false,
    });
    expect(ontime).toMatchObject({ status: "PRESENT", lateMinutes: 0, earlyLeaveMinutes: 0 });
  });

  it("open session = INCOMPLETE; nothing = ABSENT / WEEKEND / HOLIDAY / LEAVE / MISSION", () => {
    const d = "2026-11-29";
    const open = deriveDay({
      workDate: d,
      schedule,
      sessions: [{ checkInAt: cairoTimeToUtc(d, "08:00"), checkOutAt: null }],
      punches: [],
      leave: null,
      holiday: false,
    });
    expect(open.status).toBe("INCOMPLETE");
    const none = (o: Partial<Parameters<typeof deriveDay>[0]>) =>
      deriveDay({ workDate: d, schedule, sessions: [], punches: [], leave: null, holiday: false, ...o }).status;
    expect(none({})).toBe("ABSENT");
    expect(none({ workDate: "2026-11-27" })).toBe("WEEKEND");
    expect(none({ holiday: true })).toBe("HOLIDAY");
    expect(none({ leave: "SICK" })).toBe("LEAVE");
    expect(none({ leave: "MISSION" })).toBe("MISSION");
    // a leave from Thursday to Saturday uses two days, not three; somebody sent out on a day off is on a mission
    expect(none({ leave: "ANNUAL", workDate: "2026-11-27" })).toBe("WEEKEND");
    expect(none({ leave: "UNPAID", holiday: true })).toBe("HOLIDAY");
    expect(none({ leave: "MISSION", workDate: "2026-11-27" })).toBe("MISSION");
  });

  it("whoever shows up on a leave or mission day is neither late nor early", () => {
    const d = "2026-11-29";
    const day = {
      workDate: d,
      schedule,
      sessions: [],
      punches: [cairoTimeToUtc(d, "11:00"), cairoTimeToUtc(d, "13:00")],
      holiday: false,
    };
    expect(deriveDay({ ...day, leave: null })).toMatchObject({ status: "LATE" });
    for (const leave of ["MISSION", "ANNUAL"] as const)
      expect(deriveDay({ ...day, leave })).toMatchObject({
        status: "PRESENT",
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
        workedMinutes: 120,
      });
  });
});

describe("fingerprint normalisation", () => {
  const schedule = { startTime: "09:00", endTime: "17:00", graceMinutes: 15, weekendDays: [5] };
  const d = "2026-11-29";
  const at = (hhmm: string) => cairoTimeToUtc(d, hhmm);

  it("merges punches within 2 minutes and groups per Cairo work date", () => {
    const days = normalizePunches([
      { ref: "7", at: at("08:58"), direction: null },
      { ref: "7", at: at("08:59"), direction: null },
      { ref: "7", at: at("17:05"), direction: null },
      { ref: "9", at: at("09:40"), direction: "IN" },
    ]);
    expect(days).toHaveLength(2);
    expect(days[0]!.punches).toHaveLength(2);
    expect(days[0]!.duplicates).toHaveLength(1);
    expect(punchProblems(days[0]!, schedule)).toEqual([]);
    expect(punchProblems(days[1]!, schedule).sort()).toEqual(["LATE_ARRIVAL", "MISSING_OUT"]);
  });

  it("out without in, early leave", () => {
    const [day] = normalizePunches([
      { ref: "3", at: at("09:05"), direction: "OUT" },
      { ref: "3", at: at("15:00"), direction: "OUT" },
    ]);
    expect(punchProblems(day!, schedule).sort()).toEqual(["EARLY_LEAVE", "OUT_WITHOUT_IN"]);
  });

  describe("a day with one punch", () => {
    const schedule = { startTime: "09:00", endTime: "17:00", graceMinutes: 15, weekendDays: [5] };
    const d = "2026-11-29";
    const at = (hhmm: string) => cairoTimeToUtc(d, hhmm);

    it("a lone OUT punch is a departure: the arrival is unknown, so nobody is 8 hours late", () => {
      const day = deriveDay({
        workDate: d,
        schedule,
        sessions: [],
        punches: [{ at: at("17:05"), direction: "OUT" }],
        leave: null,
        holiday: false,
      });
      expect(day).toMatchObject({ status: "INCOMPLETE", firstIn: null, lateMinutes: 0, earlyLeaveMinutes: 0 });
      expect(day.lastOut?.toISOString()).toBe(at("17:05").toISOString());
      const [n] = normalizePunches([{ ref: "3", at: at("17:05"), direction: "OUT" }]);
      expect(punchProblems(n!, schedule)).toEqual(["MISSING_IN"]);
      // leaving early is still seen
      const [e] = normalizePunches([{ ref: "3", at: at("15:00"), direction: "OUT" }]);
      expect(punchProblems(e!, schedule).sort()).toEqual(["EARLY_LEAVE", "MISSING_IN"]);
    });

    it("a lone IN punch, or one the device gives no direction for, is still an arrival", () => {
      for (const direction of ["IN", null] as const) {
        const day = deriveDay({
          workDate: d,
          schedule,
          sessions: [],
          punches: [{ at: at("09:40"), direction }],
          leave: null,
          holiday: false,
        });
        expect(day).toMatchObject({ status: "INCOMPLETE", lateMinutes: 40 });
      }
    });
  });
});
