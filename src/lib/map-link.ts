import { toLatinDigits } from "./digits";

/** A point as decimal-degree strings with 7 decimals, the way the database and the maps keep it. */
export type MapPoint = { lat: string; lng: string };

function point(lat: number, lng: number): MapPoint | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  // 0,0 is what a broken link gives, never a site
  if (lat === 0 && lng === 0) return null;
  return { lat: lat.toFixed(7), lng: lng.toFixed(7) };
}

const NUM = String.raw`([+-]?\d{1,3}(?:\.\d+)?)`;
const PAIR = new RegExp(String.raw`^\(?\s*${NUM}\s*(?:,|،|;|\s)\s*${NUM}\s*\)?$`);
const DMS = /(\d{1,3})°\s*(?:(\d{1,2})['′]\s*)?(?:(\d{1,2}(?:\.\d+)?)["″]\s*)?([NSEW])/gi;

/** 30°02'40.0"N 31°14'08.5"E — what Google shows for a dropped pin */
function fromDms(text: string): MapPoint | null {
  let lat: number | null = null;
  let lng: number | null = null;
  for (const [, d, m, s, side] of text.matchAll(DMS)) {
    const value = Number(d) + Number(m ?? 0) / 60 + Number(s ?? 0) / 3600;
    if (/[NS]/i.test(side!)) lat = /S/i.test(side!) ? -value : value;
    else lng = /W/i.test(side!) ? -value : value;
  }
  return lat === null || lng === null ? null : point(lat, lng);
}

function pair(text: string | null | undefined): MapPoint | null {
  const m = PAIR.exec((text ?? "").trim());
  return m ? point(Number(m[1]), Number(m[2])) : null;
}

function url(text: string): URL | null {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

/** links that carry no coordinates themselves and must be opened to learn where they lead (POST /api/geo does it) */
export function isShortMapLink(text: string): boolean {
  const u = url(text.trim());
  if (!u || u.protocol !== "https:") return false;
  return u.hostname === "maps.app.goo.gl" || (u.hostname === "goo.gl" && u.pathname.startsWith("/maps"));
}

/**
 * Reads a place out of whatever people paste: "30.0444, 31.2357" (Arabic digits too), degrees-minutes-seconds, a
 * Google Maps, Apple Maps or OpenStreetMap link, or geo:. Null when there is no point in it.
 */
export function parseMapLink(input: string): MapPoint | null {
  const text = toLatinDigits(input.trim())
    .replace(/\u066B/g, ".")
    .replace(/[\u200e\u200f]/g, "");
  if (!text) return null;
  const plain = pair(text) ?? (text.includes("°") ? fromDms(text) : null);
  if (plain) return plain;

  const geo = /^geo:([^?;]+)/i.exec(text);
  if (geo) return pair(geo[1]);

  const u = url(text);
  if (!u || !/^https?:$/.test(u.protocol)) return null;
  let decoded = u.href;
  try {
    decoded = decodeURIComponent(u.href);
  } catch {
    // a broken escape: read the link as it is
  }
  // the pin of a Google place; the last one is the place that was opened
  const pin = [...decoded.matchAll(new RegExp(`!3d${NUM}!4d${NUM}`, "g"))].at(-1);
  if (pin) return point(Number(pin[1]), Number(pin[2]));
  for (const key of ["q", "query", "ll", "sll", "destination", "daddr", "center", "coordinate"]) {
    const found = pair(u.searchParams.get(key)?.replace(/^loc:/, ""));
    if (found) return found;
  }
  const osm = [u.searchParams.get("mlat"), u.searchParams.get("mlon")];
  if (osm[0] && osm[1]) return pair(osm.join(","));
  const path = /\/(?:search|place|dir\/[^/]*)\/([^/@?]+)/.exec(decoded);
  const inPath = path && (pair(path[1]!.replaceAll("+", " ")) ?? fromDms(path[1]!.replaceAll("+", " ")));
  if (inPath) return inPath;
  // where the map was looking: the best the link has
  const view = new RegExp(`@${NUM},${NUM}`).exec(decoded) ?? new RegExp(`#map=\\d+/${NUM}/${NUM}`).exec(decoded);
  return view ? point(Number(view[1]), Number(view[2])) : null;
}

/** opens the place in the phone's map app (or Google Maps in a browser) */
export const mapsUrl = (lat: string, lng: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
