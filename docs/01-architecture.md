# 01 — Architecture

## Stack (decided)

| Layer  | Choice                                                                                                                                                  | Why                                                           |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| App    | **Next.js 16** (App Router, TypeScript strict, React 19, Turbopack)                                                                                     | One codebase for staff desktop, field PWA, client portal, API |
| DB     | **PostgreSQL 17**                                                                                                                                       | Decimal money, row locks, LISTEN/NOTIFY, partial indexes      |
| ORM    | **Prisma 7** with `prisma.config.ts` and `@prisma/adapter-pg` (driver adapter is mandatory in v7; `.env` is not auto-loaded → `import "dotenv/config"`) | Typed queries                                                 |
| Auth   | **Better Auth** (username + admin plugins, sessions in Postgres, passkey plugin behind a setting)                                                       | Credentials-first, maintained                                 |
| Jobs   | **pg-boss** in a separate `worker` container, cron in `Africa/Cairo`                                                                                    | No Redis needed                                               |
| PDF    | **Playwright (Chromium)** rendering HTML templates in the worker, Arabic fonts embedded                                                                 | Only reliable Arabic shaping                                  |
| UI     | Tailwind CSS v4 + shadcn/ui (Radix) + `DirectionProvider` RTL, lucide icons                                                                             | Matches the design system                                     |
| Forms  | react-hook-form + zod (schemas shared with the server)                                                                                                  |                                                               |
| Tables | TanStack Table + TanStack Virtual; custom keyboard grid for the estimate editor                                                                         |                                                               |
| Charts | Recharts                                                                                                                                                |                                                               |
| i18n   | next-intl, locales `ar` (default, RTL) and `en`; numbers `ar-EG-u-nu-latn`                                                                              |                                                               |
| PWA    | Serwist service worker, `web-push` (VAPID), Dexie (IndexedDB outbox)                                                                                    |                                                               |
| Media  | sharp (WebP, thumbs, watermark), blockhash/pHash, archiver (zip)                                                                                        |                                                               |
| Maps   | Leaflet + OpenStreetMap tiles                                                                                                                           | Free, no key                                                  |
| Excel  | exceljs                                                                                                                                                 | Import price lists, fingerprint exports; exports              |
| Tests  | Vitest, Testcontainers (Postgres), Playwright e2e (mocked geolocation)                                                                                  |                                                               |
| Deploy | Contabo VPS, Docker Compose: `web`, `worker`, `db`, `nginx` (TLS via certbot), `backup`                                                                 |                                                               |

## Pinned versions and API notes (verified 2026-11-28)

Exact versions live in `package.json` / `pnpm-lock.yaml`. pnpm is pinned via `packageManager` (`pnpm@10.34.9`); `.npmrc` sets `manage-package-manager-versions=true` so an older global pnpm downloads the pinned one. Native build scripts are allow-listed in `package.json#pnpm.onlyBuiltDependencies`.

| Package                                      | Version | Held back because / API note                                                                                                                                                                                           |
| -------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| next                                         | 16.4.x  | **`middleware.ts` is renamed `proxy.ts`** in Next 16 (`src/proxy.ts`). Turbopack is the default. `next dev` writes `AGENTS.md` and points to `node_modules/next/dist/docs/` — read those docs before using a Next API. |
| prisma / @prisma/client / @prisma/adapter-pg | 7.10.x  | Prisma 8 is only an RC.                                                                                                                                                                                                |
| typescript                                   | ~6.0.3  | TS 7 is not supported by typescript-eslint (`<6.1`). TS 6 rejects `moduleResolution: node` (node10).                                                                                                                   |
| eslint                                       | 9.39.x  | ESLint 10 is not supported by eslint-config-next's react/import/jsx-a11y plugins. ESLint 9 is past end of support; move to 10 when eslint-config-next does.                                                            |
| pg-boss                                      | 12.x    | ESM-only, **named export**: `import { PgBoss } from "pg-boss"` (no default export since v11). `fromPrisma(tx)` enqueues jobs inside a Prisma transaction. Requires Node ≥ 22.12.                                       |
| web-push                                     | 4.x     | ESM-only, **named exports** (`sendNotification`, `setVapidDetails`, `generateVAPIDKeys`). `@types/web-push` 3.x still types a default export: a default import type-checks but fails at runtime.                       |
| archiver                                     | 8.x     | ESM-only.                                                                                                                                                                                                              |
| better-auth                                  | 1.7.x   | Prisma adapter `better-auth/adapters/prisma`; `username` + `admin` plugins from `better-auth/plugins`. Passkey lives in a separate `@better-auth/passkey` package (behind `attendance.requirePasskey`).                |
| zod                                          | 4.x     | `@hookform/resolvers` 7.x supports zod 4.                                                                                                                                                                              |
| @tanstack/react-table                        | 9.x     | v9 API (not v8).                                                                                                                                                                                                       |
| vitest                                       | 5.x     | Requires Node ≥ 22.12. Config is `vitest.config.mts` (ESM).                                                                                                                                                            |
| dotenv                                       | 18.x    | `import "dotenv/config"` unchanged.                                                                                                                                                                                    |
| @types/node                                  | 22.x    | Tracks the Node 22 runtime, not the latest @types.                                                                                                                                                                     |

Worker build: `tsc` does not rewrite `@/` aliases and several deps are ESM-only, so the worker is bundled (Phase 0 task), not compiled with `tsconfig.worker.json` + CommonJS.

## Shape: modular monolith

```
src/
  app/
    (auth)/login
    (staff)/            desktop shell — dashboard, clients, estimates, catalog, projects, inventory, hr, finance, settings
    (field)/field/      mobile PWA shell for site engineers (route prefix /field)
    (portal)/portal/    client portal (route prefix /portal)
    api/
      v1/field/*        versioned, idempotent REST for the PWA (and the future Expo app)
      media/[id]        authenticated media → X-Accel-Redirect
      pdf/[kind]/[id]   PDF download (generated by worker, cached)
      events            SSE stream (chat, notifications)
      auth/[...all]     Better Auth
  modules/<module>/
    schema.ts           zod input/output schemas (shared client/server)
    service.ts          business logic, transactions, audit — the ONLY place that writes
    repo.ts             scoped Prisma queries (forUser(ctx))
    dto.ts              output mappers; portal DTOs live in dto.portal.ts
    actions.ts          server actions for staff/portal UIs (thin: parse → assertCan → service)
    components/         module UI
    CLAUDE.md           module notes for Claude Code (short)
    __tests__/
  lib/
    db.ts               Prisma client with adapter-pg
    auth/               session, can(), assertCan(), scopes
    money.ts            Decimal helpers + the ONE rounding rule
    geo.ts              haversine, distance-with-accuracy, jitter, speed
    time.ts             Africa/Cairo workDate helpers
    storage/            StorageDriver + LocalDiskDriver
    jobs/               pg-boss client + job names
    push/               web-push sender
    audit.ts
    errors.ts           typed domain errors → HTTP/UI mapping
    sequence.ts         gapless numbering
  worker/               pg-boss workers: pdf, thumbnails, pings, nightly jobs, payroll compute, zips
  styles/tokens.css     design tokens
  i18n/                 messages/ar.json, messages/en.json
```

Modules: `auth, users, catalog, estimates, quotations, crm, projects, inventory, purchasing, contractors, attendance, tasks, reports, payroll, custody, finance, portal, chat, media, notifications, approvals, dashboards, settings, audit`.

## Non-negotiable invariants

1. **Money**: `Decimal` only (Prisma `Decimal`, `decimal.js` in code). Unit prices/rates `Decimal(14,4)`; quantities `Decimal(14,3)`; totals `Decimal(14,2)`. Rounding rule (in `money.ts` only): round each line total to 2 dp (half-up), sum lines, apply supervision % on the subtotal and round, then discount. Never `number` for money.
2. **Time**: DB stores `timestamptz` (UTC). `workDate` is a `date` computed in `Africa/Cairo` (Egypt observes DST). The server clock is the official time for attendance.
3. **Snapshots**: a sent estimate version, a locked payroll run, an issued invoice and a posted stock movement are immutable. Corrections are new rows (new version, adjustment line, credit note, reversal movement).
4. **Ledgers**: stock and custody are append-only ledgers with projections (`StockBalance`, custody balance). Balances change only inside the posting transaction with `SELECT … FOR UPDATE`.
5. **Authorization in depth**: `assertCan` in actions/handlers **and** scoped repos **and** separate portal DTOs. The portal lock is enforced in the portal layout guard, `/api/media`, chat and SSE routes.
6. **Idempotency**: every field mutation carries `clientMutationId` (unique per table) + `capturedAt`; retries return the original result.
7. **Audit**: sensitive writes write `AuditLog` inside the same transaction.
8. **Approvals**: one generic `ApprovalRequest`/`ApprovalStep` engine; at most one open request per subject.
9. **No float GPS logic on the client**: the client only collects; the server decides.

## Request flows

- Staff UI → server action → `assertCan` → `service` (transaction + audit) → revalidate.
- Field PWA → Dexie outbox → `POST /api/v1/field/...` (idempotent) → same `service`. Check-in/out and pings are online-only (nonce).
- Background → pg-boss jobs → services.

## Jobs (worker)

| Job                            | Schedule (Cairo)                                 |
| ------------------------------ | ------------------------------------------------ |
| `attendance.morning-reminder`  | 06:55 daily                                      |
| `attendance.morning-board`     | 07:35 daily                                      |
| `attendance.random-pings.plan` | on check-in (schedules 2–4 pings in the session) |
| `attendance.auto-close`        | 23:59 daily                                      |
| `reports.mark-missing`         | 02:00 daily                                      |
| `finance.lock-suggestions`     | 02:30 daily + on events                          |
| `media.process`                | on upload                                        |
| `pdf.render`                   | on demand (concurrency 1–2)                      |
| `zip.build`                    | on demand                                        |
| `payroll.compute`              | on demand                                        |
| `notifications.push`           | on event                                         |
| `backup.verify`                | weekly (restore test into a scratch DB)          |

## Deployment (Contabo)

- Docker Compose services: `nginx` (TLS, gzip, `X-Accel-Redirect` internal location `/protected-media/` → `/data/media`), `web` (Next standalone), `worker` (same image, different command, Chromium installed, `mem_limit`), `db` (Postgres 17, volume), `backup` (cron: nightly `pg_dump` + `restic` of `/data/media` and dumps to offsite S3-compatible storage, 30 daily / 12 monthly).
- Media volume `/data/media`, DB volume `/data/pg`. Health checks on all services.
- Environments: `staging` and `production` on the same VPS (separate compose projects and DBs) or two VPSs.
- CI (GitHub Actions): typecheck, lint, unit, integration (Testcontainers), e2e on PR; build image; deploy via SSH + `docker compose pull && up -d` + `prisma migrate deploy`.

## Security

HTTPS only (geolocation and camera require it). CSP, rate-limit login and field endpoints, bcrypt/argon2 via Better Auth, session revocation, no secrets in the repo, uploads size/type validated, EXIF stripped on client copies.
