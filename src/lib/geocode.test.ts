import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findPlace, resetGeocoder } from "./geocode";

const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "OK",
    (e: { code?: string }) => e.code ?? String(e),
  );

beforeEach(() => {
  resetGeocoder();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  delete process.env.GEOCODER_URL;
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  delete process.env.GEOCODER_URL;
});

describe("findPlace", () => {
  it("answers coordinates and full links without asking anybody", async () => {
    expect(await findPlace("u1", "30.0444, 31.2357")).toEqual({
      point: { lat: "30.0444000", lng: "31.2357000" },
      places: [],
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("searches an address once and remembers the answer", async () => {
    fetchMock.mockResolvedValueOnce(
      json([
        { lat: "29.9602", lon: "31.2569", display_name: "المعادي، القاهرة، مصر" },
        { lat: "nonsense", lon: "31", display_name: "x" },
      ]),
    );
    const expected = {
      point: null,
      places: [{ lat: "29.9602000", lng: "31.2569000", label: "المعادي، القاهرة، مصر" }],
    };
    expect(await findPlace("u1", "المعادي")).toEqual(expected);
    expect(await findPlace("u2", " المعادي ")).toEqual(expected);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const asked = new URL(String(fetchMock.mock.calls[0]![0]));
    expect(asked.origin).toBe("https://nominatim.openstreetmap.org");
    expect(asked.searchParams.get("countrycodes")).toBe("eg");
    expect([...asked.searchParams.keys()].sort()).toEqual(["accept-language", "countrycodes", "format", "limit", "q"]);
  });

  it("asks one question a second", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(async () => json([]));
    const both = Promise.all([findPlace("u1", "مدينة نصر"), findPlace("u1", "حلوان")]);
    await vi.advanceTimersByTimeAsync(10);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_100);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await both;
  });

  it("says so when the search is off or down", async () => {
    process.env.GEOCODER_URL = "off";
    expect(await code(findPlace("u1", "المعادي"))).toBe("GEOCODER_UNAVAILABLE");
    delete process.env.GEOCODER_URL;
    fetchMock.mockResolvedValueOnce(json({ error: "busy" }, 503));
    expect(await code(findPlace("u1", "المعادي"))).toBe("GEOCODER_UNAVAILABLE");
  });

  it("limits each person", async () => {
    fetchMock.mockImplementation(async () => json([]));
    for (let i = 0; i < 20; i++) await code(findPlace("u1", `https://example.com/${i}`));
    expect(await code(findPlace("u1", "https://example.com/x"))).toBe("RATE_LIMITED");
    expect(await code(findPlace("u2", "https://example.com/x"))).toBe("VALIDATION");
  });

  it("opens a short link by its redirects, on Google's own hosts only", async () => {
    fetchMock.mockResolvedValueOnce(
      redirect("https://www.google.com/maps/place/Site/@29.9,31.2,17z/data=!3m1!4b1!8m2!3d29.9602123!4d31.2569456"),
    );
    expect(await findPlace("u1", "https://maps.app.goo.gl/AbC")).toEqual({
      point: { lat: "29.9602123", lng: "31.2569456" },
      places: [],
    });
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ redirect: "manual" });

    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(redirect("https://internal.example/secret"));
    expect(await code(findPlace("u1", "https://maps.app.goo.gl/evil"))).toBe("VALIDATION");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reads the place behind the consent page", async () => {
    fetchMock.mockResolvedValueOnce(
      redirect(
        `https://consent.google.com/ml?continue=${encodeURIComponent("https://www.google.com/maps?q=30.1,31.3")}`,
      ),
    );
    expect((await findPlace("u1", "https://goo.gl/maps/AbC")).point).toEqual({ lat: "30.1000000", lng: "31.3000000" });
  });

  it("asks for something to look for", async () => {
    expect(await code(findPlace("u1", "ab"))).toBe("VALIDATION");
    expect(await code(findPlace("u1", "https://example.com/page"))).toBe("VALIDATION");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
