/** System health: worker heartbeat stored as a Setting (no server-only — the worker imports this). */
import type { PrismaClient } from "@/generated/prisma/client";

export const HEARTBEAT_KEY = "system.workerHeartbeat";

export async function recordHeartbeat(db: PrismaClient, now: Date = new Date()): Promise<void> {
  const value = { at: now.toISOString(), pid: process.pid };
  await db.setting.upsert({ where: { key: HEARTBEAT_KEY }, update: { value }, create: { key: HEARTBEAT_KEY, value } });
}

/** Seconds since the last worker heartbeat, or null if the worker never ran. */
export async function workerHeartbeatAgeSec(db: PrismaClient, now: Date = new Date()): Promise<number | null> {
  const row = await db.setting.findUnique({ where: { key: HEARTBEAT_KEY } });
  const at = (row?.value as { at?: string } | null)?.at;
  return at ? Math.max(0, Math.round((now.getTime() - new Date(at).getTime()) / 1000)) : null;
}
