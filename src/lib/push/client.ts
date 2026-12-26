/**
 * Browser side of web push, shared by the staff app, the field app and the portal. Browser-only (never import from a
 * server file). "On" means both the browser permission and a live subscription: a phone whose permission was granted
 * long ago but has no subscription is "off", and `enablePush` creates it.
 */
type Json<T> = { ok: true; data: T } | { ok: false; code: string };

async function call<T>(url: string, body?: unknown): Promise<Json<T>> {
  try {
    const r = await fetch(
      url,
      body === undefined
        ? undefined
        : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
    );
    return ((await r.json().catch(() => null)) as Json<T> | null) ?? { ok: false, code: "INTERNAL" };
  } catch {
    return { ok: false, code: "OFFLINE" };
  }
}

const bytes = (b64: string) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

export const pushSupported = () =>
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  typeof Notification !== "undefined";

/** iPhone and iPad deliver web push only to the app opened from the home screen. */
export const needsHomeScreen = () =>
  typeof window !== "undefined" &&
  /iphone|ipad|ipod/i.test(navigator.userAgent) &&
  !window.matchMedia("(display-mode: standalone)").matches &&
  (navigator as { standalone?: boolean }).standalone !== true;

const registration = async () =>
  (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));

type SubJson = { endpoint: string; keys: { p256dh: string; auth: string } };
const save = (sub: PushSubscription, deviceId?: string | null) => {
  const { endpoint, keys } = sub.toJSON() as SubJson;
  return call("/api/push/subscribe", { endpoint, keys, deviceId: deviceId ?? null });
};

export type PushState = "unsupported" | "denied" | "off" | "on";

export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ? "on" : "off";
}

export type PushFailure = "unsupported" | "denied" | "not_configured" | "failed";

/** Asks for the permission when needed, subscribes this browser and saves it for the signed-in user. */
export async function enablePush(deviceId?: string | null): Promise<{ ok: true } | { ok: false; reason: PushFailure }> {
  if (!pushSupported()) return { ok: false, reason: "unsupported" };
  try {
    if ((await Notification.requestPermission()) !== "granted") return { ok: false, reason: "denied" };
    const key = await call<{ publicKey: string | null }>("/api/push/key");
    if (!key.ok) return { ok: false, reason: "failed" };
    if (!key.data.publicKey) return { ok: false, reason: "not_configured" };
    const reg = await registration();
    await navigator.serviceWorker.ready;
    const options = { userVisibleOnly: true, applicationServerKey: bytes(key.data.publicKey) };
    let sub: PushSubscription;
    try {
      sub = await reg.pushManager.subscribe(options);
    } catch (e) {
      // a subscription made with an older server key blocks a new one: drop it and try once more
      const old = await reg.pushManager.getSubscription();
      if (!old) throw e;
      await old.unsubscribe();
      sub = await reg.pushManager.subscribe(options);
    }
    return (await save(sub, deviceId)).ok ? { ok: true } : { ok: false, reason: "failed" };
  } catch {
    return { ok: false, reason: "failed" };
  }
}

/** On app start: a browser that already has notifications on belongs to whoever is signed in now. Never prompts. */
export async function resyncPush(deviceId?: string | null) {
  if ((await pushState().catch(() => "off")) !== "on") return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (sub) await save(sub, deviceId);
}

/** Before sign-out: the next person on this phone must not see this user's notifications. */
export async function silencePush() {
  if (!pushSupported()) return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (sub) await call("/api/push/unsubscribe", { endpoint: sub.endpoint });
}

/** The user turned notifications off on this device. */
export async function disablePush() {
  if (!pushSupported()) return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (!sub) return;
  await call("/api/push/unsubscribe", { endpoint: sub.endpoint });
  await sub.unsubscribe();
}

/** Sends a real push through the server; false when nothing went out. */
export async function sendTestPush() {
  const r = await call<{ sent: number }>("/api/push/test", {});
  return r.ok && r.data.sent > 0;
}
