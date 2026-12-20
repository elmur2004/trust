/**
 * Per test file: clone the migrated template into a fresh database and point DATABASE_URL at it before any
 * module that creates the Prisma client is imported. Also stubs next/headers so getCtx() works outside Next.
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, inject, vi } from "vitest";

const withDb = (url: string, database: string) => {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
};

const adminUrl = inject("testDbAdminUrl");
const template = inject("testDbTemplate");
const name = `trust_t_${randomUUID().replaceAll("-", "").slice(0, 12)}`;

const admin = new pg.Client({ connectionString: adminUrl });
await admin.connect();
await admin.query(`CREATE DATABASE "${name}" TEMPLATE "${template}"`);
await admin.end();

process.env.DATABASE_URL = withDb(adminUrl, name);
process.env.BETTER_AUTH_SECRET ??= "integration-test-secret-0123456789abcdef";
process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
process.env.APP_URL ??= "http://localhost:3000";
process.env.AUTH_RATE_LIMIT = "off";

vi.mock("next/headers", async () => {
  const { testHeaders } = await import("./next-headers");
  return {
    headers: async () => testHeaders.current,
    cookies: async () => ({
      get: (k: string) => {
        const m = testHeaders.current.get("cookie")?.match(new RegExp(`(?:^|; )${k.replace(".", "\\.")}=([^;]*)`));
        return m ? { name: k, value: decodeURIComponent(m[1]!) } : undefined;
      },
      getAll: () => [],
      set: () => undefined,
      delete: () => undefined,
      has: () => false,
    }),
  };
});

afterAll(async () => {
  const g = globalThis as unknown as { prisma?: { $disconnect(): Promise<void> } };
  await g.prisma?.$disconnect();
  // every scenario of this file is also a check that the books still add up (see ledger-reconcile.ts)
  const { reconcileLedgers } = await import("./ledger-reconcile");
  const wrong = await reconcileLedgers(process.env.DATABASE_URL!);
  const c = new pg.Client({ connectionString: adminUrl });
  await c.connect();
  await c.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await c.end();
  if (wrong.length)
    throw new Error(`Stored figures do not reconcile after this file:\n${wrong.slice(0, 20).join("\n")}`);
});
