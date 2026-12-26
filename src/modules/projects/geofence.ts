/** Pure rules of the site-location picker (docs/modules/05 "Geofence picker"). */
import { parseMapLink, type MapPoint } from "@/lib/map-link";

export const RADIUS_MIN = 20;
export const RADIUS_MAX = 1000;

/** The radius the circle and the slider show while the number is still being typed. */
export function radiusValue(text: string, fallback = 100): number {
  const n = Number(text);
  if (!text.trim() || !Number.isFinite(n)) return fallback;
  return Math.min(RADIUS_MAX, Math.max(RADIUS_MIN, Math.round(n)));
}

/** The typed coordinates when they already make a place; half-typed ones don't move the map. */
export const fieldsPoint = (lat: string, lng: string): MapPoint | null =>
  lat && lng ? parseMapLink(`${lat}, ${lng}`) : null;

/** The map moves to a new pin only when it would otherwise be off screen or too far out to see the site. */
export const needsRecenter = (pinVisible: boolean, zoom: number) => !pinVisible || zoom < 15;

export type PlaceSearch =
  | { kind: "point"; point: MapPoint }
  | { kind: "places"; places: (MapPoint & { label: string })[] }
  | { kind: "error"; code: "NO_PLACE_IN_LINK" | "TOO_SHORT" | "RATE_LIMITED" | "GEOCODER_UNAVAILABLE" | "INTERNAL" };

/** Coordinates and full links are read here; short links and addresses are asked of POST /api/geo. */
export async function searchPlace(text: string, send: typeof fetch = fetch): Promise<PlaceSearch> {
  const q = text.trim();
  const direct = parseMapLink(q);
  if (direct) return { kind: "point", point: direct };
  if (q.length < 3) return { kind: "error", code: "TOO_SHORT" };
  try {
    const res = await send("/api/geo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q }),
    });
    const body = (await res.json()) as {
      ok: boolean;
      code?: string;
      details?: { reason?: string };
      data?: { point: MapPoint | null; places: (MapPoint & { label: string })[] };
    };
    if (body.ok && body.data)
      return body.data.point ? { kind: "point", point: body.data.point } : { kind: "places", places: body.data.places };
    const reason = body.details?.reason ?? body.code;
    const known = ["NO_PLACE_IN_LINK", "TOO_SHORT", "RATE_LIMITED", "GEOCODER_UNAVAILABLE"] as const;
    return { kind: "error", code: known.find((k) => k === reason) ?? "INTERNAL" };
  } catch {
    return { kind: "error", code: "GEOCODER_UNAVAILABLE" };
  }
}
