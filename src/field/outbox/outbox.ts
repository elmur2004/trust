/**
 * Offline outbox (.claude/skills/field-mutation): writes are queued with their clientMutationId and replayed in
 * order. 2xx → removed; 4xx (a decision by the server) → kept as failed with the error, never retried blindly;
 * 5xx/429/401 → exponential backoff (5 s … 5 min); no signal → a try every 5 to 30 s, and at once when the signal comes
 * back or the app is opened again. Check-in/out and pings never go through here (online-only).
 */
import { liveQuery } from "dexie";
import { forgetPages } from "../pages";
import { fieldDb, type OutboxItem } from "./db";

const BACKOFF_MS = [5_000, 15_000, 60_000, 120_000, 300_000];
/** Nothing reached the server, so there is nobody to spare: the wait only saves battery. */
const NO_SIGNAL_MS = [5_000, 15_000, 30_000];

/** Who is signed in on this phone: undefined until read from the phone's store. */
let user: string | null | undefined;

/** An item without an owner was queued before owners were recorded. */
const isMine = (it: OutboxItem, me: string | null) => !it.userId || it.userId === me;

async function currentUser(): Promise<string | null> {
  if (user === undefined) {
    try {
      user = (await fieldDb().kv.get("userId"))?.value ?? null;
    } catch {
      user = null; // no local store to read
    }
  }
  return user;
}

/** Called by the field app with the signed-in user, before anything is sent. */
export async function setOutboxUser(userId: string) {
  user = userId;
  const before = (await fieldDb().kv.get("userId"))?.value;
  if (before === userId) return;
  // reads and pages cached for the previous person are theirs
  if (before) await forgetPages();
  await fieldDb().kv.put({ key: "userId", value: userId });
}

const countOf = async (mine: boolean) => {
  const me = await currentUser();
  return (await fieldDb().outbox.toArray()).filter((it) => isMine(it, me) === mine).length;
};
/** My writes still waiting to be sent: nothing newer may overtake them. */
export async function pendingCount() {
  const me = await currentUser();
  const rows = await fieldDb().outbox.where("status").equals("pending").sortBy("createdAt");
  return rows.filter((it) => isMine(it, me)).length;
}
/** My writes that have not reached the server (waiting or refused). */
export const unsentCount = () => countOf(true);
/** Writes of other accounts kept on this phone until their owner signs in. */
export const othersCount = () => countOf(false);

export async function enqueue(item: {
  url: string;
  body: Record<string, unknown>;
  label: string;
  method?: OutboxItem["method"];
  file?: OutboxItem["file"];
  /** The caller sends everything itself once all of a write's parts are stored. */
  hold?: boolean;
}) {
  const id = (item.body.clientMutationId as string | undefined) ?? crypto.randomUUID();
  const row: OutboxItem = {
    id,
    userId: await currentUser(),
    url: item.url,
    method: item.method ?? "POST",
    body: { ...item.body, clientMutationId: id, capturedAt: item.body.capturedAt ?? new Date().toISOString() },
    label: item.label,
    file: item.file ?? null,
    // strictly increasing: a photo and the write that uses it can be stored in the same millisecond
    createdAt: (lastCreated = Math.max(Date.now(), lastCreated + 1)),
    attempts: 0,
    nextAttemptAt: 0,
    status: "pending",
    error: null,
  };
  await fieldDb().outbox.put(row);
  if (!item.hold) void flush();
  return id;
}

let lastCreated = 0;

/** Ids of the other queued rows this one's body names (its photos, its signature). */
function needs(row: OutboxItem, ids: ReadonlySet<string>) {
  return Object.entries(row.body)
    .filter(([k]) => k !== "clientMutationId")
    .flatMap(([, v]) => (Array.isArray(v) ? v : [v]))
    .filter((v): v is string => typeof v === "string" && v !== row.id && ids.has(v));
}

/** Answers of delivered writes somebody is waiting for (id → response body). */
const answers = new Map<string, unknown>();
/** Ask for the server's answer of a write; read it with `answerOf` after `flush()`. */
export const expectAnswer = (id: string) => void answers.set(id, undefined);
export function answerOf(id: string) {
  const a = answers.get(id);
  answers.delete(id);
  return a;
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
  const me = await currentUser();
  const items = (await fieldDb().outbox.where("status").equals("pending").sortBy("createdAt")).filter((it) =>
    isMine(it, me),
  );
  for (const it of items) {
    if (!now && it.nextAttemptAt > Date.now()) break; // keep the order: later items wait for earlier ones
    // a write whose photo or signature was refused is not sent without it: it is refused along with it
    const refused = await fieldDb().outbox.where("status").equals("failed").sortBy("createdAt");
    const [missing] = needs(it, new Set(refused.map((r) => r.id)));
    if (missing) {
      const error = refused.find((r) => r.id === missing)!.error;
      await fieldDb().outbox.update(it.id, { status: "failed", error });
      continue;
    }
    let res: Response;
    try {
      res = await fetch(it.url, requestOf(it));
    } catch {
      await putOff(it, NO_SIGNAL_MS[Math.min(misses++, NO_SIGNAL_MS.length - 1)]!);
      break;
    }
    misses = 0;
    if (res.ok) {
      if (answers.has(it.id)) answers.set(it.id, await res.json().catch(() => null));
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

type Sendable = Pick<OutboxItem, "method" | "body" | "file">;

/** The HTTP request of a queued (or about to be queued) write. */
export const requestOf = (it: Sendable): RequestInit => (it.file ? multipart(it) : json(it));

const json = (it: Sendable): RequestInit => ({
  method: it.method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(it.body),
});

/** Photo items: the file plus every body field as text (arrays/objects as JSON). */
function multipart(it: Sendable): RequestInit {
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

/**
 * Retry a failed item, optionally patching its body (e.g. adding the over-plan reason). Same clientMutationId. The
 * refused photos and signature it needs go again with it.
 */
export async function retry(id: string, patch: Record<string, unknown> = {}) {
  const it = await fieldDb().outbox.get(id);
  if (!it) return;
  const failed = await fieldDb().outbox.where("status").equals("failed").sortBy("createdAt");
  for (const need of needs(it, new Set(failed.map((r) => r.id))))
    await fieldDb().outbox.update(need, { status: "pending", nextAttemptAt: 0, error: null });
  await fieldDb().outbox.update(id, {
    status: "pending",
    nextAttemptAt: 0,
    error: null,
    body: { ...it.body, ...patch },
  });
  void flush();
}

/**
 * What throwing `id` away takes with it: every write that needs it (it could never be sent without it) and the unsent
 * photos and signatures only those writes use (nothing else would ever refer to them).
 */
export function goesWith(items: OutboxItem[], id: string): OutboxItem[] {
  const ids = new Set(items.map((i) => i.id));
  const gone = new Set([id]);
  for (let size = 0; size !== gone.size;) {
    size = gone.size;
    for (const i of items) if (needs(i, gone).length) gone.add(i.id);
  }
  for (const i of items.filter((x) => gone.has(x.id)))
    for (const need of needs(i, ids))
      if (!items.some((x) => !gone.has(x.id) && needs(x, new Set([need])).length)) gone.add(need);
  return items.filter((i) => gone.has(i.id));
}

export async function discard(id: string) {
  const items = await fieldDb().outbox.toArray();
  await fieldDb().outbox.bulkDelete(goesWith(items, id).map((i) => i.id));
}

function watch<T>(read: () => Promise<T>, cb: (value: T) => void, fallback: T) {
  const sub = liveQuery(read).subscribe({ next: cb, error: () => cb(fallback) });
  return () => sub.unsubscribe();
}

/** Live list of my items for the UI (oldest first). */
export const watchOutbox = (cb: (items: OutboxItem[]) => void) =>
  watch(
    async () => {
      const me = await currentUser();
      return (await fieldDb().outbox.orderBy("createdAt").toArray()).filter((it) => isMine(it, me));
    },
    cb,
    [],
  );

/** Live count of the other accounts' items. */
export const watchOthers = (cb: (n: number) => void) => watch(othersCount, cb, 0);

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
