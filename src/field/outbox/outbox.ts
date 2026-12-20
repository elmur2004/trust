/**
 * Offline outbox (.claude/skills/field-mutation): writes are queued with their clientMutationId and replayed in
 * order. 2xx → removed; 4xx (a decision by the server) → kept as failed with the error, never retried blindly;
 * 5xx/429/401 → exponential backoff (5 s … 5 min); no signal → a try every 5 to 30 s, and at once when the signal comes
 * back or the app is opened again. Check-in/out and pings never go through here (online-only).
 */
import { liveQuery } from "dexie";
import { fieldDb, type OutboxItem } from "./db";

const BACKOFF_MS = [5_000, 15_000, 60_000, 120_000, 300_000];
/** Nothing reached the server, so there is nobody to spare: the wait only saves battery. */
const NO_SIGNAL_MS = [5_000, 15_000, 30_000];

export async function enqueue(item: {
  url: string;
  body: Record<string, unknown>;
  label: string;
  method?: OutboxItem["method"];
  file?: OutboxItem["file"];
}) {
  const id = (item.body.clientMutationId as string | undefined) ?? crypto.randomUUID();
  const row: OutboxItem = {
    id,
    url: item.url,
    method: item.method ?? "POST",
    body: { ...item.body, clientMutationId: id, capturedAt: item.body.capturedAt ?? new Date().toISOString() },
    label: item.label,
    file: item.file ?? null,
    createdAt: Date.now(),
    attempts: 0,
    nextAttemptAt: 0,
    status: "pending",
    error: null,
  };
  await fieldDb().outbox.put(row);
  void flush();
  return id;
}

let running: Promise<number> | null = null;
let misses = 0; // tries without signal since the last delivery or the last "try now"
let soon: ReturnType<typeof setTimeout> | undefined;

/**
 * Sends due items in creation order; returns how many were delivered. A call made while a pass is running waits for
 * it and then runs its own pass, so items queued meanwhile are not left for the timer. `now` does not wait for an item
 * that was put off: the signal is back, or someone opened the app.
 */
export function flush(now = false): Promise<number> {
  if (running) return running.then((n) => flush(now).then((m) => n + m));
  if (typeof navigator !== "undefined" && navigator.onLine === false) return Promise.resolve(0);
  if (now) misses = 0;
  // cleared in `finally` of the promise, never inside the pass: a pass that ends before this assignment would leave
  // `running` set for good, and every later call would wait for it in an endless loop
  running = pass(now).finally(() => (running = null));
  return running;
}

async function pass(now: boolean): Promise<number> {
  let sent = 0;
  const items = await fieldDb().outbox.where("status").equals("pending").sortBy("createdAt");
  for (const it of items) {
    if (!now && it.nextAttemptAt > Date.now()) break; // keep the order: later items wait for earlier ones
    let res: Response;
    try {
      res = await fetch(it.url, it.file ? multipart(it) : json(it));
    } catch {
      await putOff(it, NO_SIGNAL_MS[Math.min(misses++, NO_SIGNAL_MS.length - 1)]!);
      break;
    }
    misses = 0;
    if (res.ok) {
      await fieldDb().outbox.delete(it.id);
      sent += 1;
      continue;
    }
    if (res.status >= 500 || res.status === 429 || res.status === 401) {
      await fieldDb().outbox.update(it.id, { attempts: it.attempts + 1 }); // only the server's refusals count
      await putOff(it, BACKOFF_MS[Math.min(it.attempts, BACKOFF_MS.length - 1)]!);
      break;
    }
    const error = (await res.json().catch(() => null)) as OutboxItem["error"];
    await fieldDb().outbox.update(it.id, {
      status: "failed",
      attempts: it.attempts + 1,
      error: error ?? { code: "INTERNAL", messageAr: "" },
    });
  }
  return sent;
}

const json = (it: OutboxItem): RequestInit => ({
  method: it.method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(it.body),
});

/** Photo items: the file plus every body field as text (arrays/objects as JSON). */
function multipart(it: OutboxItem): RequestInit {
  const fd = new FormData();
  for (const [k, v] of Object.entries(it.body)) {
    if (v === undefined || v === null) continue;
    fd.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  }
  fd.append("file", it.file!.blob, it.file!.name);
  return { method: it.method, body: fd };
}

async function putOff(it: OutboxItem, wait: number) {
  await fieldDb().outbox.update(it.id, { nextAttemptAt: Date.now() + wait });
  clearTimeout(soon);
  soon = setTimeout(() => void flush(), wait);
}

/** Retry a failed item, optionally patching its body (e.g. adding the over-plan reason). Same clientMutationId. */
export async function retry(id: string, patch: Record<string, unknown> = {}) {
  const it = await fieldDb().outbox.get(id);
  if (!it) return;
  await fieldDb().outbox.update(id, {
    status: "pending",
    nextAttemptAt: 0,
    error: null,
    body: { ...it.body, ...patch },
  });
  void flush();
}

export const discard = (id: string) => fieldDb().outbox.delete(id);

/** Live list for the UI (oldest first). */
export const watchOutbox = (cb: (items: OutboxItem[]) => void) => {
  const sub = liveQuery(() => fieldDb().outbox.orderBy("createdAt").toArray()).subscribe({
    next: cb,
    error: () => cb([]),
  });
  return () => sub.unsubscribe();
};

/** Starts the sync loop: at once when the signal returns or the app is opened, on focus, and every 30 s. Returns stop. */
export function startSync() {
  const tick = () => void flush();
  const now = () => void flush(true);
  const onVisible = () => document.visibilityState === "visible" && now();
  window.addEventListener("online", now);
  window.addEventListener("focus", tick);
  document.addEventListener("visibilitychange", onVisible);
  const timer = window.setInterval(tick, 30_000);
  now();
  return () => {
    window.removeEventListener("online", now);
    window.removeEventListener("focus", tick);
    document.removeEventListener("visibilitychange", onVisible);
    window.clearInterval(timer);
    clearTimeout(soon);
  };
}
