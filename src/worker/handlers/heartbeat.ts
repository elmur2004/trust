import { writeFile } from "node:fs/promises";
import { db } from "@/lib/db";
import { recordHeartbeat } from "@/modules/system/service";

/** Touched on every heartbeat; the worker container's healthcheck fails when it is older than 3 minutes. */
export const ALIVE_FILE = process.env.WORKER_ALIVE_FILE ?? "/tmp/trust-worker-alive";

/** Every minute: proves the worker is alive (shown by /api/health as workerAgeSec, and the container healthcheck). */
export async function heartbeat(): Promise<void> {
  await recordHeartbeat(db);
  await writeFile(ALIVE_FILE, new Date().toISOString()).catch(() => undefined);
}
