/** Server-side geofence maths. The client only collects samples; the server decides. */
export interface GeoSample {
  lat: number;
  lng: number;
  accuracy: number; // meters
  timestamp: number; // ms epoch (device)
}
export interface LatLng {
  lat: number;
  lng: number;
}

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Inside when distance ≤ radius + min(accuracy, 50 m). */
export function withinFence(best: GeoSample, site: LatLng, radiusM: number, accuracyAllowanceCapM = 50) {
  const distanceM = haversineM(best, site);
  const allowed = radiusM + Math.min(best.accuracy, accuracyAllowanceCapM);
  return { inside: distanceM <= allowed, distanceM, allowedM: allowed };
}

/** Best = most accurate sample that is fresh (≤ maxAgeMs vs server now). */
export function pickBestSample(samples: GeoSample[], serverNowMs: number, maxAgeMs = 30_000): GeoSample | null {
  const fresh = samples.filter((s) => serverNowMs - s.timestamp <= maxAgeMs && s.timestamp <= serverNowMs + 5_000);
  if (fresh.length === 0) return null;
  return fresh.reduce((a, b) => (b.accuracy < a.accuracy ? b : a));
}

/** Suspicious when all samples are identical to 7 dp, or accuracy is exactly 0 or 1. Flag, never reject. */
export function isJitterSuspect(samples: GeoSample[]): boolean {
  if (samples.some((s) => s.accuracy === 0 || s.accuracy === 1)) return true;
  if (samples.length < 3) return false;
  const key = (s: GeoSample) => `${s.lat.toFixed(7)},${s.lng.toFixed(7)}`;
  return new Set(samples.map(key)).size === 1;
}

export function impliedSpeedKmh(prev: LatLng & { at: number }, curr: LatLng & { at: number }): number {
  const hours = Math.abs(curr.at - prev.at) / 3_600_000;
  if (hours === 0) return Infinity;
  return haversineM(prev, curr) / 1000 / hours;
}
