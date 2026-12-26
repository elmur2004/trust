/** The GPS watch stays open while the person takes photos, so what is sent is fresh. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startSampling } from "../device";

type Fix = (p: GeolocationPosition) => void;
const position = (timestamp: number) =>
  ({ coords: { latitude: 30.1, longitude: 31.6, accuracy: 8 }, timestamp }) as GeolocationPosition;

describe("startSampling", () => {
  let emit: Fix;
  const clearWatch = vi.fn();
  const getCurrentPosition = vi.fn((ok: Fix) => ok(position(Date.now())));
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    clearWatch.mockClear();
    getCurrentPosition.mockClear();
    vi.stubGlobal("navigator", {
      geolocation: {
        watchPosition: (ok: Fix) => {
          emit = ok;
          return 1;
        },
        getCurrentPosition,
        clearWatch,
      },
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const fix = () => emit(position(Date.now()));

  it("keeps watching after the first samples and sends the newest ones", async () => {
    const s = startSampling(3);
    for (let i = 0; i < 3; i++) fix();
    await s.ready;
    expect(clearWatch).not.toHaveBeenCalled();
    vi.setSystemTime(1_040_000); // forty seconds of taking photos
    fix();
    const sent = await s.take();
    expect(sent).toHaveLength(3);
    expect(sent.at(-1)!.timestamp).toBe(1_040_000);
    expect(getCurrentPosition).not.toHaveBeenCalled();
    s.stop();
    expect(clearWatch).toHaveBeenCalledWith(1);
  });

  it("asks for a new fix when the phone stopped reporting", async () => {
    const s = startSampling(2);
    fix();
    fix();
    await s.ready;
    vi.setSystemTime(1_040_000);
    const sent = await s.take();
    expect(sent.at(-1)!.timestamp).toBe(1_040_000);
    expect(getCurrentPosition).toHaveBeenCalledOnce();
    s.stop();
  });

  it("goes on with what it has after the window, and fails with no fix at all", async () => {
    const one = startSampling(5);
    fix();
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(one.ready).resolves.toBeUndefined();
    one.stop();
    const none = startSampling(5);
    const failed = expect(none.ready).rejects.toThrow("GEO_TIMEOUT");
    await vi.advanceTimersByTimeAsync(15_000);
    await failed;
  });
});
