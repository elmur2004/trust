/**
 * Enqueue from the web app or a service. Pass `tx` to enqueue inside the caller's Prisma transaction
 * (pg-boss `fromPrisma`): the job exists only if the transaction commits.
 */
import "server-only";
import { fromPrisma, PgBoss } from "pg-boss";
import type { Tx } from "@/lib/db";
import type { JobName, JobPayloads } from "./names";

const g = globalThis as unknown as { trustBoss?: Promise<PgBoss>; trustQueues?: Set<string> };

/** Send-only instance for the web process: no maintenance, no cron, no migrations (the worker owns those). */
export function getBoss(): Promise<PgBoss> {
  g.trustBoss ??= (async () => {
    const boss = new PgBoss({
      connectionString: process.env.DATABASE_URL!,
      schema: "pgboss",
      supervise: false,
      schedule: false,
      migrate: false,
    });
    boss.on("error", (e: unknown) => console.error("[jobs]", e));
    await boss.start();
    return boss;
  })().catch((e: unknown) => {
    g.trustBoss = undefined; // don't cache a failed start forever; the next enqueue retries
    throw e;
  });
  return g.trustBoss;
}

export async function enqueue<N extends JobName>(
  name: N,
  data: JobPayloads[N],
  opts: { tx?: Tx; singletonKey?: string; startAfter?: Date } = {},
): Promise<string | null> {
  const boss = await getBoss();
  // pg-boss ≥ 10 needs the queue to exist before send; the worker creates queues too, this covers a cold start
  if (!g.trustQueues?.has(name)) {
    await boss.createQueue(name).catch(() => undefined);
    (g.trustQueues ??= new Set()).add(name);
  }
  return boss.send(name, data as object, {
    singletonKey: opts.singletonKey,
    startAfter: opts.startAfter,
    db: opts.tx ? fromPrisma(opts.tx) : undefined,
  });
}
