/** IndexedDB (Dexie) stores of the field PWA: the write outbox and the device id. Browser-only. */
import Dexie, { type Table } from "dexie";

export interface OutboxItem {
  /** = clientMutationId sent to the server (idempotency key). */
  id: string;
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

class FieldDb extends Dexie {
  outbox!: Table<OutboxItem, string>;
  kv!: Table<KV, string>;
  constructor() {
    super("trust-field");
    this.version(1).stores({ outbox: "id, status, createdAt", kv: "key" });
  }
}

let instance: FieldDb | null = null;
export const fieldDb = () => (instance ??= new FieldDb());
