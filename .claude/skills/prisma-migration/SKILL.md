---
name: prisma-migration
description: The Prisma 7 + PostgreSQL migration workflow for this repo, including raw SQL for CHECK constraints, partial unique indexes and triggers. Use whenever prisma/schema.prisma changes or a DB constraint is needed.
---

Prisma 7 facts for this repo:

- Config lives in `prisma.config.ts` (schema path, migrations path, seed, datasource URL via `env("DATABASE_URL")`, with `import "dotenv/config"` because Prisma 7 does not load `.env`).
- The client is generated to `src/generated/prisma` (`generator client { provider = "prisma-client" }`) and instantiated in `src/lib/db.ts` with `new PrismaPg({ connectionString })` → `new PrismaClient({ adapter })`.

Workflow:

1. Edit `prisma/schema.prisma`. Follow conventions in its header comment (Decimal sizes, Timestamptz, soft actor refs).
2. `pnpm prisma format && pnpm prisma validate`.
3. `pnpm prisma migrate dev --create-only --name <snake_name>`.
4. Open the new `migration.sql`. Append raw SQL needed (CHECK, partial unique index, trigger). For the **first** migration paste all of `prisma/sql/constraints.sql`. Keep `constraints.sql` as the readable catalogue of raw SQL.
5. `pnpm prisma migrate dev` to apply, then `pnpm db:generate`.
6. Run the `schema-guardian` agent.

Prisma 7 gotchas seen in this repo (2026-11-28):

- `migrate dev --create-only` refuses to run non-interactively when it raises data-loss/unique warnings. Fallback: create `prisma/migrations/<UTC yyyymmddhhmmss>_<name>/migration.sql` from `pnpm prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`, append the raw SQL, then `pnpm prisma migrate dev` to apply it (the DB must be in sync with the previous migrations).
- `migrate diff --from-migrations` needs `datasource.shadowDatabaseUrl` in a Prisma config (the `--shadow-database-url` flag is gone); use a temporary config pointing at a scratch DB.
- Raw-SQL triggers raise `immutable: …` (SQLSTATE P0001); `src/lib/http/problem.ts` maps them to 423 LOCKED. Row triggers don't fire on TRUNCATE, so test cleanup uses fresh databases or TRUNCATE, never DELETE of frozen rows.
- Local dev DB without Docker: `pnpm db:local init|start|stop` (PostgreSQL 17 binaries, data in `.data/pg`, port 5433).

Never:

- edit a migration that has been applied anywhere (create a new one);
- run `prisma migrate reset` or `prisma db push` against shared/staging/prod DBs;
- drop or rename a column in one step — add → backfill (script or SQL) → switch code → drop later.

Production: `prisma migrate deploy` runs in the deploy step before the new web container starts.
