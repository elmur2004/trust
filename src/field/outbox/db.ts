/** IndexedDB (Dexie) stores of the field PWA: the write outbox, the device id and cached reads. Browser-only. */
import Dexie, { type Table } from "dexie";

export interface OutboxItem {
  /** = clientMutationId sent to the server (idempotency key). */
  id: string;
  /** Who made it: only their session sends it, so a shared phone never records it under someone else. */
  userId?: string | null;
  url: string;
  method: "POST" | "PUT" | "PATCH";
  body: Record<string, unknown>;
  /** A photo queued with the write: sent as multipart (`file` + the body fields as text). */
  file?: { blob: Blob; name: string } | null;
  /** Short Arabic label for the "قيد الإرسال" sheet. */
  label: string;
  createdAt: number;
  attempts: number;
  nextAttemptAt: number;
  status: "pending" | "failed";
  /** Server problem body for failed items (code, messageAr, details). */
  error?: { code: string; messageAr: string; details?: unknown } | null;
}

export interface KV {
  key: string;
  value: string;
}

/** The last good answer of a read, shown when there is no signal (with the time it was fetched). */
export interface Cached {
  key: string;
  value: unknown;
  savedAt: number;
}

class FieldDb extends Dexie {
  outbox!: Table<OutboxItem, string>;
  kv!: Table<KV, string>;
  cache!: Table<Cached, string>;
  constructor() {
    super("trust-field");
    this.version(1).stores({ outbox: "id, status, createdAt", kv: "key" });
    this.version(2).stores({ cache: "key" });
  }
}

let instance: FieldDb | null = null;
export const fieldDb = () => (instance ??= new FieldDb());
