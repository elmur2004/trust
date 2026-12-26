/** The camera's position: the latest fix while it is open, only when location is already allowed. Browser-only. */

/** A position older than this says nothing about where the photo was taken. */
const FIX_MAX_AGE_MS = 5 * 60_000;

/** Never prompts and never makes the shutter wait; `read` gives what is known at that instant. */
export function watchGrantedPosition(nav: Navigator, now: () => number = Date.now) {
  let fix: { lat: number; lng: number; at: number } | null = null;
  let watch: number | null = null;
  let stopped = false;
  void (async () => {
    try {
      const p = await nav.permissions.query({ name: "geolocation" });
      if (stopped || p.state !== "granted") return;
      watch = nav.geolocation.watchPosition(
        (g) => (fix = { lat: g.coords.latitude, lng: g.coords.longitude, at: now() }),
        () => undefined,
        { enableHighAccuracy: true, maximumAge: 30_000 },
      );
    } catch {
      /* no permissions API on this browser: the photo goes without a place */
    }
  })();
  return {
    read: (): { lat?: number; lng?: number } =>
      fix && now() - fix.at < FIX_MAX_AGE_MS ? { lat: fix.lat, lng: fix.lng } : {},
    stop: () => {
      stopped = true;
      if (watch !== null) nav.geolocation.clearWatch(watch);
    },
  };
}
