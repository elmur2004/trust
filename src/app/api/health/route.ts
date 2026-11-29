import { db } from "@/lib/db";
import { workerHeartbeatAgeSec } from "@/modules/system/service";

export const dynamic = "force-dynamic";

/** Liveness for nginx/compose and the uptime check: DB reachable + worker heartbeat age. No auth, no data. */
export async function GET() {
  let dbOk = false;
  let workerAgeSec: number | null = null;
  try {
    await db.$queryRaw`SELECT 1`;
    dbOk = true;
    workerAgeSec = await workerHeartbeatAgeSec(db);
  } catch {
    dbOk = false;
  }
  return Response.json(
    { ok: dbOk, db: dbOk ? "ok" : "down", workerAgeSec, at: new Date().toISOString() },
    { status: dbOk ? 200 : 503 },
  );
}
