import { describe, expect, it } from "vitest";
import { isShortMapLink, mapsUrl, parseMapLink } from "./map-link";

const at = (lat: string, lng: string) => ({ lat, lng });

describe("parseMapLink", () => {
  it.each([
    ["30.0444, 31.2357", at("30.0444000", "31.2357000")],
    ["(30.0444 31.2357)", at("30.0444000", "31.2357000")],
    ["٣٠٫٠٤٤٤، ٣١٫٢٣٥٧", at("30.0444000", "31.2357000")],
    ["geo:30.0444,31.2357?z=17", at("30.0444000", "31.2357000")],
    [`30°02'40.0"N 31°14'08.5"E`, at("30.0444444", "31.2356944")],
    ["https://www.google.com/maps?q=30.0444,31.2357", at("30.0444000", "31.2357000")],
    ["https://maps.google.com/?q=loc:30.0444,31.2357", at("30.0444000", "31.2357000")],
    ["https://www.google.com/maps/search/?api=1&query=30.0444%2C31.2357", at("30.0444000", "31.2357000")],
    ["https://www.google.com/maps/search/30.0444,+31.2357?entry=tts", at("30.0444000", "31.2357000")],
    ["https://maps.apple.com/?ll=30.0444,31.2357&q=Site", at("30.0444000", "31.2357000")],
    ["https://www.openstreetmap.org/?mlat=30.0444&mlon=31.2357#map=17/30.1/31.1", at("30.0444000", "31.2357000")],
    ["https://www.openstreetmap.org/#map=17/30.0444/31.2357", at("30.0444000", "31.2357000")],
    [
      `https://www.google.com/maps/place/30%C2%B002'40.0%22N+31%C2%B014'08.5%22E/@30.04,31.23,17z`,
      at("30.0444444", "31.2356944"),
    ],
  ])("reads %s", (text, expected) => {
    expect(parseMapLink(text)).toEqual(expected);
  });

  it("prefers the place's pin to where the map was looking", () => {
    expect(
      parseMapLink(
        "https://www.google.com/maps/place/Maadi/@29.96,31.25,14z/data=!4m6!3m5!1s0x0:0x0!8m2!3d29.9602123!4d31.2569456",
      ),
    ).toEqual(at("29.9602123", "31.2569456"));
    expect(parseMapLink("https://www.google.com/maps/@29.96,31.25,14z")).toEqual(at("29.9600000", "31.2500000"));
  });

  it("answers null when there is no place in it", () => {
    for (const text of [
      "",
      "المعادي شارع ٩",
      "12",
      "95.1, 31.2",
      "30.1, 200.5",
      "0, 0",
      "https://example.com/hello",
      "https://maps.app.goo.gl/AbCdEf123",
      "https://maps.google.com/?q=Maadi",
      "javascript:alert(1)",
      "https://www.google.com/maps/place/%E0%A4%A",
    ])
      expect(parseMapLink(text), text).toBeNull();
  });

  it("knows the short links that must be opened first", () => {
    expect(isShortMapLink("https://maps.app.goo.gl/AbCdEf123?g_st=ic")).toBe(true);
    expect(isShortMapLink("https://goo.gl/maps/AbCd")).toBe(true);
    for (const text of ["http://maps.app.goo.gl/x", "https://goo.gl/other", "https://maps.app.goo.gl.evil.com/x", "hi"])
      expect(isShortMapLink(text), text).toBe(false);
  });

  it("builds a link that opens the map", () => {
    expect(parseMapLink(mapsUrl("30.0444000", "31.2357000"))).toEqual(at("30.0444000", "31.2357000"));
  });
});
