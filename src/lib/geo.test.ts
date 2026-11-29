import { describe, expect, it } from "vitest";
import { haversineM, impliedSpeedKmh, isJitterSuspect, pickBestSample, withinFence } from "./geo";

// A site in El Shorouk (approximate)
const site = { lat: 30.1218, lng: 31.6056 };
const offsetNorth = (m: number) => ({ lat: site.lat + m / 111_320, lng: site.lng });

describe("geo", () => {
  it("haversine ≈ 100 m for a 100 m northward offset", () => {
    expect(haversineM(site, offsetNorth(100))).toBeGreaterThan(99);
    expect(haversineM(site, offsetNorth(100))).toBeLessThan(101);
  });

  it("accepts inside radius", () => {
    expect(withinFence({ ...offsetNorth(80), accuracy: 10, timestamp: 0 }, site, 100).inside).toBe(true);
  });

  it("rejects 121 m outside a 100 m fence when accuracy is 10 m (allowance 110 m)", () => {
    expect(withinFence({ ...offsetNorth(121), accuracy: 10, timestamp: 0 }, site, 100).inside).toBe(false);
  });

  it("caps the accuracy allowance at 50 m", () => {
    expect(withinFence({ ...offsetNorth(160), accuracy: 90, timestamp: 0 }, site, 100).inside).toBe(false);
    expect(withinFence({ ...offsetNorth(149), accuracy: 90, timestamp: 0 }, site, 100).inside).toBe(true);
  });

  it("picks the most accurate fresh sample and ignores stale ones", () => {
    const now = 1_000_000;
    const best = pickBestSample(
      [
        { ...site, accuracy: 5, timestamp: now - 60_000 }, // stale
        { ...site, accuracy: 20, timestamp: now - 2_000 },
        { ...site, accuracy: 12, timestamp: now - 1_000 },
      ],
      now,
    );
    expect(best?.accuracy).toBe(12);
  });

  it("flags identical samples and accuracy 0/1", () => {
    const s = { ...site, accuracy: 15, timestamp: 0 };
    expect(isJitterSuspect([s, s, s, s, s])).toBe(true);
    expect(isJitterSuspect([{ ...s, accuracy: 1 }])).toBe(true);
    expect(isJitterSuspect([s, { ...s, lat: s.lat + 0.00001 }, { ...s, lng: s.lng + 0.00002 }])).toBe(false);
  });

  it("computes implied speed (Shorouk → Zagazig in 10 min is impossible)", () => {
    const zagazig = { lat: 30.5877, lng: 31.502 };
    expect(impliedSpeedKmh({ ...site, at: 0 }, { ...zagazig, at: 10 * 60_000 })).toBeGreaterThan(150);
  });
});
