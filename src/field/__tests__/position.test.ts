import { describe, expect, it, vi } from "vitest";
import { watchGrantedPosition } from "../position";

function phone(state: "granted" | "prompt" | "denied") {
  let report: ((g: { coords: { latitude: number; longitude: number } }) => void) | null = null;
  const geolocation = {
    watchPosition: vi.fn((ok: typeof report) => ((report = ok), 7)),
    clearWatch: vi.fn(),
  };
  return {
    nav: { permissions: { query: async () => ({ state }) }, geolocation } as unknown as Navigator,
    geolocation,
    move: (latitude: number, longitude: number) => report?.({ coords: { latitude, longitude } }),
  };
}
const settled = () => new Promise((r) => setTimeout(r, 0));

describe("the camera's position", () => {
  it("is read at the shutter when location is already allowed, and forgotten when old", async () => {
    let now = 1000;
    const p = phone("granted");
    const w = watchGrantedPosition(p.nav, () => now);
    await settled();
    expect(w.read()).toEqual({}); // nothing yet: the shutter does not wait
    p.move(30.1, 31.2);
    expect(w.read()).toEqual({ lat: 30.1, lng: 31.2 });
    now += 6 * 60_000;
    expect(w.read()).toEqual({});
    w.stop();
    expect(p.geolocation.clearWatch).toHaveBeenCalledWith(7);
  });
  it("never asks for the permission", async () => {
    for (const state of ["prompt", "denied"] as const) {
      const p = phone(state);
      const w = watchGrantedPosition(p.nav);
      await settled();
      expect(p.geolocation.watchPosition).not.toHaveBeenCalled();
      expect(w.read()).toEqual({});
    }
    expect(watchGrantedPosition({} as Navigator).read()).toEqual({});
  });
});
