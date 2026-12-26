import "server-only";
import { DomainError, RateLimited, Validation } from "./errors";
import { isShortMapLink, parseMapLink, type MapPoint } from "./map-link";

/**
 * Finding a place on the map: a pasted link or coordinates, a short Google link, or an address.
 * Addresses go to OpenStreetMap's Nominatim (its rules: one request a second, results kept, no autocomplete), or to
 * the server named in GEOCODER_URL; GEOCODER_URL=off switches address search off. Only the typed text is sent.
 */
export type Place = MapPoint & { label: string };
export type PlaceAnswer = { point: MapPoint; places: [] } | { point: null; places: Place[] };

const DAY = 24 * 3600_000;
const cache = new Map<string, { at: number; places: Place[] }>();
const calls = new Map<string, number[]>();
let queue: Promise<unknown> = Promise.resolve();
let lastCall = 0;

const unavailable = () =>
  new DomainError("GEOCODER_UNAVAILABLE", "البحث عن العنوان مش متاح دلوقتي. حط الدبوس على الخريطة أو الصق اللينك", 503);

/** at most 20 questions a minute for each person */
function countCall(userId: string, now: number) {
  const recent = (calls.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= 20) throw RateLimited();
  calls.set(userId, [...recent, now]);
  if (calls.size > 500) for (const [k, v] of calls) if (now - v.at(-1)! > 60_000) calls.delete(k);
}

/** one request at a time, a second apart, for the whole process */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = lastCall + 1_000 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
    return work();
  });
  queue = run.catch(() => undefined);
  return run;
}

async function searchAddress(q: string): Promise<Place[]> {
  const base = process.env.GEOCODER_URL?.trim() || "https://nominatim.openstreetmap.org";
  if (base === "off") throw unavailable();
  const key = q.toLowerCase().replace(/\s+/g, " ");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < DAY) return hit.places;
  const url = new URL("search", base.endsWith("/") ? base : `${base}/`);
  url.search = new URLSearchParams({
    q: key,
    format: "jsonv2",
    limit: "6",
    countrycodes: "eg",
    "accept-language": "ar",
  }).toString();
  const places = await inTurn(async () => {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "construction-site-map-picker/1.0", Accept: "application/json" },
        signal: AbortSignal.timeout(6_000),
      });
      if (!res.ok) throw new Error(`geocoder answered ${res.status}`);
      const rows: unknown = await res.json();
      if (!Array.isArray(rows)) throw new Error("geocoder answered something else");
      return rows.flatMap((row: { lat?: unknown; lon?: unknown; display_name?: unknown }): Place[] => {
        const found = parseMapLink(`${String(row?.lat)}, ${String(row?.lon)}`);
        return found && typeof row.display_name === "string"
          ? [{ ...found, label: row.display_name.slice(0, 300) }]
          : [];
      });
    } catch (e) {
      console.warn("[geocode]", e instanceof Error ? e.message : e);
      throw unavailable();
    }
  });
  if (cache.size >= 200) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), places });
  return places;
}

const LINK_HOSTS = new Set([
  "maps.app.goo.gl",
  "goo.gl",
  "maps.google.com",
  "www.google.com",
  "google.com",
  "consent.google.com",
]);

/** follows a short Google link by its redirects only (known hosts, no page is read) until one carries the place */
async function openShortLink(link: string): Promise<MapPoint | null> {
  let next = new URL(link);
  for (let hop = 0; hop < 5; hop++) {
    if (next.protocol !== "https:" || !LINK_HOSTS.has(next.hostname)) return null;
    let res: Response;
    try {
      res = await fetch(next, { redirect: "manual", signal: AbortSignal.timeout(6_000) });
    } catch {
      throw unavailable();
    }
    await res.body?.cancel();
    const to = res.headers.get("location");
    if (!to) return null;
    next = new URL(to, next);
    // the cookie-consent page keeps the real address in ?continue=
    const inner = next.hostname === "consent.google.com" ? next.searchParams.get("continue") : null;
    const found = parseMapLink(inner ?? next.href);
    if (found) return found;
  }
  return null;
}

export async function findPlace(userId: string, text: string): Promise<PlaceAnswer> {
  const q = text.trim();
  const direct = parseMapLink(q);
  if (direct) return { point: direct, places: [] };
  countCall(userId, Date.now());
  if (isShortMapLink(q)) {
    const point = await openShortLink(q);
    if (!point)
      throw Validation("اللينك ده مفيهوش مكان محدد. افتحه وانسخ اللينك الكامل أو الإحداثيات", {
        field: "q",
        reason: "NO_PLACE_IN_LINK",
      });
    return { point, places: [] };
  }
  if (/^https?:/i.test(q))
    throw Validation("اللينك ده مفيهوش مكان محدد. افتحه وانسخ اللينك الكامل أو الإحداثيات", {
      field: "q",
      reason: "NO_PLACE_IN_LINK",
    });
  if (q.length < 3) throw Validation("اكتب العنوان أو الصق لينك الخريطة", { field: "q", reason: "TOO_SHORT" });
  return { point: null, places: await searchAddress(q) };
}

/** tests only: forget what was asked before */
export function resetGeocoder() {
  cache.clear();
  calls.clear();
  queue = Promise.resolve();
  lastCall = 0;
}
