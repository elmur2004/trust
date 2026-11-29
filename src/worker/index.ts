/**
 * pg-boss worker entry. Runs in its own container (Chromium for PDFs, memory-limited).
 * Bundled by scripts/build-worker.mjs (ESM, `@/` aliases resolved, `server-only` shimmed).
 */
import "dotenv/config";
// pg-boss ≥ 11 is ESM-only with a named export (no default export).
import { PgBoss } from "pg-boss";
import { db } from "@/lib/db";
import { recordHeartbeat } from "@/modules/system/service";
import { registerAll } from "./registry";

async function main() {
  // In production the schema is pre-created for the app role (deploy/db/roles.sql), which has no CREATE on the
  // database; `CREATE SCHEMA IF NOT EXISTS` would fail there even though the schema exists.
  const [schema] = await db.$queryRaw<{ exists: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'pgboss') AS "exists"`;
  const boss = new PgBoss({
    connectionString: process.env.DATABASE_URL!,
    schema: "pgboss",
    createSchema: !schema?.exists,
  });
  boss.on("error", (e: unknown) => console.error("[worker]", e));
  await boss.start();
  const names = await registerAll(boss);
  await recordHeartbeat(db);
  console.log(`[worker] started; handlers: ${names.join(", ")}`);

  const stop = async (signal: string) => {
    console.log(`[worker] ${signal}: stopping`);
    await boss.stop({ graceful: true, timeout: 20_000 });
    await db.$disconnect();
    process.exit(0);
  };
  process.once("SIGTERM", () => void stop("SIGTERM"));
  process.once("SIGINT", () => void stop("SIGINT"));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
