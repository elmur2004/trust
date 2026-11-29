# TRUST Platform — Claude Code guide

Internal system for **TRUST for Construction and Interior Design** (Egypt): estimates/BOQ (المقايسة), catalog & pricing, CRM & quotations, projects with site stores, GPS-fenced attendance, tasks & daily reports, payroll, custody (العهد), client finance with portal lock, client portal, chats, dashboards.

## Read before working
1. `docs/00-requirements.md` — what and why (glossary in §2). Arabic domain words must match the glossary.
2. `docs/01-architecture.md` — stack, folder shape, **invariants** (money, time, snapshots, ledgers, authz, idempotency).
3. `docs/02-roadmap.md` — phases and definition of done. Current progress: `docs/STATUS.md`.
4. The module spec in `docs/modules/` for the feature you touch.
5. `design/DESIGN_SYSTEM.md` before any UI work.
6. `prisma/schema.prisma` is the data model; `prisma/sql/constraints.sql` holds raw-SQL constraints.

## Stack
Next.js 16 (App Router, TS strict) · Prisma 7 (`prisma.config.ts`, `@prisma/adapter-pg`, client generated to `src/generated/prisma`) · PostgreSQL 17 · Better Auth · pg-boss worker · Playwright PDF · Tailwind v4 + shadcn/ui (RTL) · next-intl (ar default) · Serwist PWA + web-push + Dexie · Vitest + Testcontainers + Playwright · Docker Compose on a Contabo VPS.

## Commands
```bash
pnpm dev                 # web on :3000 (DB on :5433: `docker compose -f docker-compose.dev.yml up -d db` or `pnpm db:local start`)
pnpm worker:dev          # pg-boss worker (esbuild bundle + restart); `pnpm worker:build` for dist/worker/index.mjs
pnpm db:migrate          # prisma migrate dev
pnpm db:generate         # prisma generate
pnpm db:seed             # realistic Arabic demo data
pnpm typecheck && pnpm lint
pnpm test                # vitest unit
pnpm test:int            # vitest + Testcontainers, or TEST_DATABASE_URL (role with CREATEDB) without Docker
pnpm test:e2e            # playwright (needs the seeded DB + app on :3000)
```

## Hard rules
- **Money**: never `number`. Use `src/lib/money.ts` (decimal.js). Unit prices 4 dp, quantities 3 dp, totals 2 dp; round per line then sum; supervision % on subtotal. Only `money.ts` rounds.
- **Time**: store UTC `timestamptz`; derive `workDate` with `src/lib/time.ts` in `Africa/Cairo`. Server time is official for attendance.
- **Writes only in `service.ts`**, inside `prisma.$transaction`, with `AuditLog` for sensitive actions. Actions/route handlers are thin: parse (zod) → `assertCan` → service.
- **Authz in depth**: `assertCan` + scoped repo (`forUser(ctx)`) + portal DTOs (`dto.portal.ts`) that never include cost, labour, contractor, margin or internal data. Portal lock enforced in the portal layout guard and in media/chat/SSE routes.
- **Immutable**: sent estimate versions, posted stock movements, issued invoices, locked payroll runs, policy versions. Correct with new rows (version, reversal, credit, adjustment).
- **Stock**: post via `inventory/service.postMovement` only (row lock on `StockBalance`, never negative, over-plan → `PENDING_APPROVAL` + `VarianceRequest`).
- **Field API**: `/api/v1/field/*`, idempotent by `clientMutationId`; check-in/out and pings need a server nonce and are online-only. The client collects GPS; the server decides.
- **UI**: Arabic first, RTL, logical Tailwind classes only (`ms-/me-/ps-/pe-/start/end`; `ml-/mr-/pl-/pr-/left/right` are lint errors). All copy in `src/i18n/messages/{ar,en}.json`. Follow the design system tokens; no ad-hoc colours.
- **Migrations**: never edit an applied migration; never `prisma migrate reset` or `db push` on shared DBs. Raw SQL constraints go into migrations (see the `prisma-migration` skill).
- Never commit secrets. `.env` is local only.

## How to work
- Start a phase with `/build-phase <n>`; start a module with `/new-module <name>`.
- Plan first (the `spec-planner` agent) for anything bigger than a small fix; keep the task list updated.
- After schema changes run the `schema-guardian` agent. After money/stock/payroll/finance changes run `ledger-money-reviewer`. Before finishing a phase run `authz-auditor` and `rtl-ui-reviewer`.
- Write tests from the spec's **Acceptance** section first, then code.
- Update `docs/STATUS.md` at the end of every task (what is done, what is next, known gaps).
- When a requirement is unclear, check the transcript `docs/research/meeting-transcript-ar.txt`, then ask; record the decision in `docs/00-requirements.md` §5.

## Skills available (`.claude/skills/`)
`build-phase`, `new-module`, `prisma-migration`, `money-math`, `stock-movement`, `approval-flow`, `field-mutation`, `geofence-attendance`, `payroll-rules`, `rtl-ui`, `pdf-template`, `authz`, `seed-and-fixtures`, `deploy-contabo`.
