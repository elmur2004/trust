/**
 * Integration DB: a template database migrated once per run; every test file clones it (setup.int.ts).
 * Uses TEST_DATABASE_URL (any Postgres 17 role with CREATEDB) when set, else Testcontainers (needs Docker).
 */
import { execSync } from "node:child_process";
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

  const template = `trust_tpl_${process.pid}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${template}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${template}"`);
  await admin.end();

  execSync("pnpm prisma migrate deploy", {
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: withDb(adminUrl, template) },
  });

  project.provide("testDbAdminUrl", adminUrl);
  project.provide("testDbTemplate", template);

  return async () => {
    const c = new pg.Client({ connectionString: adminUrl });
    await c.connect();
    await c.query(`DROP DATABASE IF EXISTS "${template}" WITH (FORCE)`);
    await c.end();
    await stopContainer?.();
  };
}
