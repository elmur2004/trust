import "dotenv/config";
import pg from "pg";

/** Resolves seed project ids by code (ids are cuid()s) and exposes them as E2E_PRJ_2026_000N for the specs. */
export default async function globalSetup() {
  const url = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL (or E2E_DATABASE_URL) to the seeded database used by the app.");
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const { rows } = await c.query<{ id: string; code: string }>(
    `SELECT id, code FROM "Project" WHERE code LIKE 'PRJ-2026-%'`,
  );
  await c.end();
  if (rows.length < 2) throw new Error("Seed data missing: run `pnpm db:seed` first.");
  for (const r of rows) process.env[`E2E_${r.code.replaceAll("-", "_")}`] = r.id;
}
