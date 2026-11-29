/** Field client helpers: the server-issued device id, GPS sampling and the JSON/multipart API caller. Browser-only. */
import type { ActionResult } from "@/lib/actions/define-action";
import { fieldDb } from "./outbox/db";

export type ApiResult<T> = ActionResult<T>;

/** fetch → the `{ ok, data } | { ok: false, code, messageAr, details }` body (network failure → OFFLINE). */
export async function api<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, init);
    const body = (await res.json().catch(() => null)) as ApiResult<T> | null;
    return body ?? { ok: false, code: res.ok ? "INTERNAL" : `HTTP_${res.status}`, messageAr: "" };
  } catch {
    return { ok: false, code: "OFFLINE", messageAr: "" };
  }
}

export const postJson = <T>(url: string, body: unknown) =>
  api<T>(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Device id issued by the server once per browser (phase 5 Q6), cached in IndexedDB. */
export async function ensureDeviceId(): Promise<string | null> {
  try {
    const row = await fieldDb().kv.get("deviceId");
    if (row) return row.value;
    const r = await postJson<{ deviceId: string }>("/api/v1/field/devices", {
      label: navigator.userAgent.slice(0, 80),
    });
    if (!r.ok) return null;
    await fieldDb().kv.put({ key: "deviceId", value: r.data.deviceId });
    return r.data.deviceId;
  } catch {
    return null;
  }
}

export interface Sample {
  lat: number;
  lng: number;
  accuracy: number;
  timestamp: number;
}

/**
 * Collects `count` high-accuracy fixes over ~`windowMs` (watchPosition, maximumAge 0), then stops. Resolves with what
 * it has after the window (at least one), or rejects with the GeolocationPositionError code.
 */
export function collectSamples(count = 5, windowMs = 10_000, onProgress?: (n: number) => void): Promise<Sample[]> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new Error("GEO_UNSUPPORTED"));
    const out: Sample[] = [];
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      navigator.geolocation.clearWatch(id);
      clearTimeout(timer);
      if (out.length) resolve(out);
      else reject(new Error("GEO_TIMEOUT"));
    };
    const id = navigator.geolocation.watchPosition(
      (p) => {
        out.push({
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          accuracy: p.coords.accuracy,
          timestamp: p.timestamp || Date.now(),
        });
        onProgress?.(out.length);
        if (out.length >= count) finish();
      },
      (e) => {
        if (out.length) return finish();
        done = true;
        navigator.geolocation.clearWatch(id);
        clearTimeout(timer);
        reject(new Error(e.code === 1 ? "GEO_DENIED" : e.code === 3 ? "GEO_TIMEOUT" : "GEO_UNAVAILABLE"));
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
    );
    const timer = setTimeout(finish, windowMs + 5_000);
  });
}

/** One quick fix for "nearest site first" (low accuracy is fine; never used for attendance). */
export function quickFix(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: false, maximumAge: 120_000, timeout: 5_000 },
    );
  });
}
