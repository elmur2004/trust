import type { Tx } from "@/lib/db";

/**
 * Gapless human numbers (EST-2026-0001). Must run inside the caller's transaction (row lock; a rollback also
 * rolls the counter back). Call it as the LAST write of the transaction (the lock is held until commit).
 * Build year-based keys from the Cairo work date (`workDateOf(now)` in time.ts), not UTC: 00:30 Cairo on 1 Jan
 * is still the previous year in UTC. `prefix`/`padding` are only stored on the first call for a key.
 */
export async function nextNumber(tx: Tx, key: string, prefix: string, padding = 4): Promise<string> {
  const rows = await tx.$queryRaw<{ nextValue: number }[]>`
    INSERT INTO "Sequence" ("key", "prefix", "nextValue", "padding") VALUES (${key}, ${prefix}, 2, ${padding})
    ON CONFLICT ("key") DO UPDATE SET "nextValue" = "Sequence"."nextValue" + 1
    RETURNING "nextValue" - 1 AS "nextValue"`;
  const n = rows[0]!.nextValue;
  return `${prefix}${String(n).padStart(padding, "0")}`;
}
