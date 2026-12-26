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

let asking: Promise<string | null> | null = null;

/**
 * The signed-in person's device id on this phone (phase 5 Q6). The phone remembers one per person who used it and the
 * server picks the caller's own (or issues a new one), so a handed-over or revoked phone never sends a stale id.
 */
export function ensureDeviceId(): Promise<string | null> {
  return (asking ??= askDeviceId().finally(() => (asking = null)));
}

async function askDeviceId(): Promise<string | null> {
  try {
    const kv = fieldDb().kv;
    const last = (await kv.get("deviceId"))?.value;
    const stored = JSON.parse((await kv.get("deviceIds"))?.value ?? "[]") as string[];
    const known = [...new Set([...(last ? [last] : []), ...stored])].slice(0, 10);
    const r = await postJson<{ deviceId: string }>("/api/v1/field/devices", {
      label: navigator.userAgent.slice(0, 80),
      known,
    });
    if (!r.ok) return last ?? null;
    const id = r.data.deviceId;
    await kv.put({ key: "deviceId", value: id });
    await kv.put({ key: "deviceIds", value: JSON.stringify([...new Set([id, ...known])].slice(0, 10)) });
    return id;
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

/** Older than this when the form is sent, a new fix is asked for (the server refuses samples older than 30 s). */
const STALE_MS = 10_000;
const WINDOW_MS = 15_000;
const HIGH: PositionOptions = { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 };

const toSample = (p: GeolocationPosition): Sample => ({
  lat: p.coords.latitude,
  lng: p.coords.longitude,
  accuracy: p.coords.accuracy,
  timestamp: p.timestamp || Date.now(),
});

export interface Sampler {
  /** Enough fixes (or what there is after the window); rejects with a GEO_* error when there is none. */
  ready: Promise<void>;
  /** The newest `count` fixes, asking for a new one first if the phone went quiet. */
  take: () => Promise<Sample[]>;
  stop: () => void;
}

/**
 * Watches the position from the start of an attempt until it is sent (watchPosition, maximumAge 0), so the samples are
 * still fresh after the person has taken the photos.
 */
export function startSampling(count = 5, onProgress?: (n: number) => void): Sampler {
  const samples: Sample[] = [];
  let watch: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const add = (p: GeolocationPosition) => {
    samples.push(toSample(p));
    if (samples.length > count) samples.shift();
  };
  const stop = () => {
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    watch = null;
    clearTimeout(timer);
  };
  const ready = new Promise<void>((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new Error("GEO_UNSUPPORTED"));
    const fail = (code: string) => {
      stop();
      reject(new Error(code));
    };
    watch = navigator.geolocation.watchPosition(
      (p) => {
        add(p);
        onProgress?.(samples.length);
        if (samples.length >= count) {
          clearTimeout(timer);
          resolve();
        }
      },
      (e) => {
        if (samples.length) return resolve();
        fail(e.code === 1 ? "GEO_DENIED" : e.code === 3 ? "GEO_TIMEOUT" : "GEO_UNAVAILABLE");
      },
      HIGH,
    );
    timer = setTimeout(() => (samples.length ? resolve() : fail("GEO_TIMEOUT")), WINDOW_MS);
  });
  const take = async () => {
    const newest = samples.at(-1)?.timestamp ?? 0;
    if (Date.now() - newest > STALE_MS)
      await new Promise<void>((done) =>
        navigator.geolocation.getCurrentPosition(
          (p) => {
            add(p);
            done();
          },
          () => done(), // send what there is: the server decides
          HIGH,
        ),
      );
    return [...samples];
  };
  return { ready, take, stop };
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
