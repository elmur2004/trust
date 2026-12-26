/**
 * Integration DB: a migrated template database that every test file clones (setup.int.ts). The template is named after
 * a hash of the migration files and kept between runs, so only the first run after a migration change pays for
 * `migrate deploy`; several runs (shards) can share it at the same time.
 * Uses TEST_DATABASE_URL (any Postgres 17 role with CREATEDB) when set, else Testcontainers (needs Docker).
 */
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    testDbAdminUrl: string;
    testDbTemplate: string;
  }
}

export const withDb = (url: string, database: string) => {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
};

const MIGRATIONS = "prisma/migrations";
const READY = "trust:ready";
const KEEP_DAYS = 14;

/** The template's name follows the migrations: any change to them gives a new database. */
function templateName() {
  const h = createHash("sha256");
  for (const d of readdirSync(MIGRATIONS).sort()) {
    const dir = join(MIGRATIONS, d);
    if (!statSync(dir).isDirectory()) continue;
    h.update(d).update(readFileSync(join(dir, "migration.sql")));
  }
  return `trust_tpl_${h.digest("hex").slice(0, 12)}`;
}

/** The marker is written after the last migration: a template left half-built by a killed run is never used. */
async function isReady(admin: pg.Client, name: string) {
  const r = await admin.query<{ c: string | null }>(
    `SELECT shobj_description(oid, 'pg_database') AS c FROM pg_database WHERE datname = $1`,
    [name],
  );
  return r.rows[0]?.c?.startsWith(READY) ?? false;
}

async function dropOldTemplates(admin: pg.Client, current: string) {
  const r = await admin.query<{ datname: string; c: string | null }>(
    `SELECT datname, shobj_description(oid, 'pg_database') AS c FROM pg_database WHERE datname LIKE 'trust\\_tpl\\_%'`,
  );
  const limit = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  for (const { datname, c } of r.rows) {
    if (datname === current || !c?.startsWith(READY) || c.slice(READY.length + 1) >= limit) continue;
    await admin.query(`DROP DATABASE IF EXISTS "${datname}"`).catch(() => undefined); // in use elsewhere: leave it
  }
}

export default async function setup(project: TestProject) {
  let adminUrl = process.env.TEST_DATABASE_URL;
  let stopContainer: (() => Promise<unknown>) | undefined;

  if (!adminUrl) {
    try {
      const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
      const container = await new PostgreSqlContainer("postgres:17").start();
      adminUrl = container.getConnectionUri();
      stopContainer = () => container.stop();
    } catch (e) {
      throw new Error(
        `Integration tests need a database: set TEST_DATABASE_URL (role with CREATEDB) or install Docker for Testcontainers.\n${String(e)}`,
      );
    }
  }

  const template = templateName();
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  // one builder at a time; the others wait here and then find it ready
  await admin.query(`SELECT pg_advisory_lock(hashtext($1))`, [template]);
  try {
    if (!(await isReady(admin, template))) {
      await admin.query(`DROP DATABASE IF EXISTS "${template}" WITH (FORCE)`);
      await admin.query(`CREATE DATABASE "${template}"`);
      execSync("pnpm prisma migrate deploy", {
        stdio: "pipe",
        env: { ...process.env, DATABASE_URL: withDb(adminUrl, template) },
      });
      await admin.query(`COMMENT ON DATABASE "${template}" IS '${READY} ${new Date().toISOString().slice(0, 10)}'`);
    }
    await dropOldTemplates(admin, template);
  } finally {
    await admin.query(`SELECT pg_advisory_unlock(hashtext($1))`, [template]);
    await admin.end();
  }

  project.provide("testDbAdminUrl", adminUrl);
  project.provide("testDbTemplate", template);

  return async () => {
    await stopContainer?.();
  };
}
