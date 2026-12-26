/** The site-location picker: what a search answers, the radius the slider shows, when the map follows the pin. */
import { describe, expect, it, vi } from "vitest";
import { fieldsPoint, needsRecenter, radiusValue, searchPlace } from "../geofence";

const answer = (body: unknown) => vi.fn(async () => Response.json(body)) as unknown as typeof fetch;

describe("geofence picker", () => {
  it("reads coordinates and Google Maps links without asking the server", async () => {
    const send = vi.fn() as unknown as typeof fetch;
    for (const q of ["30.0512, 31.4123", "https://www.google.com/maps/@30.0512,31.4123,17z"])
      expect(await searchPlace(q, send)).toEqual({
        kind: "point",
        point: { lat: "30.0512000", lng: "31.4123000" },
      });
    expect(send).not.toHaveBeenCalled();
    expect(await searchPlace("مد", send)).toEqual({ kind: "error", code: "TOO_SHORT" });
  });

  it("asks /api/geo for an address and passes its results or refusal on", async () => {
    const places = [{ lat: "30.1", lng: "31.2", label: "التجمع الخامس" }];
    const send = answer({ ok: true, data: { point: null, places } });
    expect(await searchPlace("التجمع الخامس", send)).toEqual({ kind: "places", places });
    expect(send).toHaveBeenCalledWith("/api/geo", expect.objectContaining({ method: "POST" }));
    expect(
      await searchPlace("https://maps.app.goo.gl/x", answer({ ok: false, details: { reason: "NO_PLACE_IN_LINK" } })),
    ).toEqual({ kind: "error", code: "NO_PLACE_IN_LINK" });
    expect(await searchPlace("مدينة نصر", answer({ ok: false, code: "GEOCODER_UNAVAILABLE" }))).toEqual({
      kind: "error",
      code: "GEOCODER_UNAVAILABLE",
    });
    const offline = vi.fn(async () => Promise.reject(new TypeError("offline"))) as unknown as typeof fetch;
    expect(await searchPlace("مدينة نصر", offline)).toEqual({ kind: "error", code: "GEOCODER_UNAVAILABLE" });
  });

  it("keeps the circle and slider inside 20–1000 while a number is typed", () => {
    expect([radiusValue("150"), radiusValue("5"), radiusValue("5000"), radiusValue(""), radiusValue("x")]).toEqual([
      150, 20, 1000, 100, 100,
    ]);
  });

  it("moves the map only for coordinates that make a place and are not already in view", () => {
    expect(fieldsPoint("30.05", "31.4")).toEqual({ lat: "30.0500000", lng: "31.4000000" });
    expect(fieldsPoint("30.", "")).toBeNull();
    expect(fieldsPoint("95", "31")).toBeNull();
    expect(needsRecenter(false, 17)).toBe(true);
    expect(needsRecenter(true, 11)).toBe(true);
    expect(needsRecenter(true, 17)).toBe(false);
  });
});
