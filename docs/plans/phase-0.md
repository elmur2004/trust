# Phase 0 — Foundation: plan

> Produced by the `spec-planner` agent on 2026-11-28, reviewed before coding. Status: **waiting for owner answers** (§1.3) and the environment decisions (§1.4).
> Tags: **[no-DB]** can start now · **[DB-run]** code can be written now, needs Postgres to run/test · **[DB]** blocked until a database exists.

## 1. Scope check

Roadmap row 0: repo setup, Docker Compose (dev), Prisma 7 + adapter, Better Auth, roles + `can()`, scoped repos, RTL shells (staff/field/portal), tokens + fonts, i18n, audit, StorageDriver, pg-boss worker, error mapping, CI. Must test: permission matrix (table-driven), scope leakage, RTL snapshot of shells. Acceptance (`docs/modules/01-auth-roles.md`): engineer → other project's store = 403; client never sees internal data in any API response; role change revokes sessions.

### 1.1 Gaps found in existing code (verified)

- `src/lib/storage/index.ts`: traversal check `p.startsWith(root)` accepts sibling prefixes (`../media-evil/x`). Fix: `p === root || p.startsWith(root + path.sep)`.
- `server-only` is imported by `db.ts` / `storage` → throws in the worker and in Vitest integration tests. Alias it to an empty shim there.
- Vitest unit `include` is `*.test.ts` only → `.tsx` shell snapshot tests would not run.
- Better Auth core requires `email` (required + unique); schema has `User.email String?`. `admin.createUser` also requires email.
- Better Auth `username` plugin lowercases and only accepts `^[a-zA-Z0-9_.]+$`; it has no phone login. The `phone-number` plugin is OTP-centric. Plan: a small custom plugin that rewrites a phone-shaped identifier to the username in a `hooks.before` on `/sign-in/username` (keeps Better Auth's HTTP rate limit).
- Better Auth has one global session `expiresIn`; per-role TTL via `databaseHooks.session.create.before` / `session.update.before`.
- `/api/auth/admin/*` would bypass our matrix → the auth route handler uses an allowlist; admin operations go through `users/service.ts`.
- Next 16 `proxy.ts` runs on Node; it should only read cookies (optimistic). Layouts/actions/routes stay authoritative (DB session read, `disableCookieCache`).
- pg-boss 12: `send(name, data, { db: fromPrisma(tx) })` and `schedule(name, cron, data, { tz })` are available.
- Worker build broken (TS 6 + aliases + ESM-only deps); Dockerfile runner has only Next's standalone tree, which lacks worker deps. esbuild must become a direct devDependency.
- `errors.ts` hard-codes `messageAr`; CLAUDE.md requires copy in `messages/*.json`. UI maps `code` → `errors.<CODE>`; `messageAr` stays as a log fallback.

### 1.2 Permission-matrix discrepancies (spec vs `src/lib/auth/permissions.ts`)

| #   | Spec                                                          | Code                                                                        | Fix                                                                                                                           |
| --- | ------------------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| D1  | Scope: only SITE_ENG and CLIENT (01-auth-roles.md:12)         | `SCOPED_ROLES` includes STOREKEEPER                                         | Q1                                                                                                                            |
| D2  | CLIENT accept/reject own estimate                             | missing                                                                     | `estimate.clientDecide`, `estimate.viewOwn` [CLIENT, scoped]                                                                  |
| D3  | CLIENT view own quotations                                    | missing; resource has only `projectId`                                      | `quotation.viewOwn`; resource `clientId` = `ctx.clientId`                                                                     |
| D4  | CLIENT view own invoices                                      | missing                                                                     | `invoice.viewOwn` [CLIENT, scoped]                                                                                            |
| D5  | ACCOUNTANT view stock                                         | no `stock.view`                                                             | `stock.view` [O,M,A,SE(scoped),SK]                                                                                            |
| D6  | Custody: MANAGER view; SE own spends; SK none                 | no `custody.view`; `custody.spend` includes SK; no ownership                | `custody.view` [O,M,A]; drop SK from spend (or confirm); `ownerUserId` = `ctx.userId`                                         |
| D7  | Payments: MANAGER view                                        | `finance.view` has MANAGER                                                  | OK                                                                                                                            |
| D8  | Payslip view: SE, SK                                          | also M, A, DESIGNER                                                         | keep (they are employees); Phase 8 adds `payroll.dispute`                                                                     |
| D9  | Settings: MANAGER except money; ACCOUNTANT money              | no key classification                                                       | `settingActionFor(key)` (Q8)                                                                                                  |
| D10 | No DESIGNER column                                            | payslip only                                                                | Q3                                                                                                                            |
| D11 | Accounts: O/M create staff; A/M create clients                | missing                                                                     | `user.manageStaff`, `user.manageClientAccounts`, `user.resetPassword`, `user.revokeSessions` + escalation rules (Q5)          |
| D12 | 06-attendance.md:49 HR (accountant/manager) resolves problems | `attendance.reviewExceptions` [O,M]                                         | add ACCOUNTANT                                                                                                                |
| D13 | Actions needed by 03-screens                                  | missing                                                                     | `dashboard.view`, `approvals.view`, `attendance.view`, `employee.view`, `inventory.view`, `portal.view`, `media.viewApproved` |
| D14 | —                                                             | `can(eng, "stock.move")` without resource returns **true** for scoped roles | project-bound actions without resource → false for scoped roles; `assertCanInProject`                                         |
| D15 | 03-screens vs matrix (`/clients`, `/custody`, `/catalog`)     | —                                                                           | matrix wins; fix 03-screens                                                                                                   |
| D16 | authz skill says matrix values may be functions               | arrays only                                                                 | keep arrays + resource rules in `can()`; update skill                                                                         |

### 1.3 Open questions for the owner

1. STOREKEEPER scoped or unscoped? Spec line 12 + transcript 1291–1327 ("مسؤول عن المخزون بشكل كامل") suggest unscoped. Proposal: unscoped.
2. STOREKEEPER shell: proposal `/field` (check-in, store) + staff `/inventory` only.
3. DESIGNER in phases 0–8: proposal log in to a minimal field "المزيد" page (payslip).
4. Phone login: is a phone unique per account? Latin-only usernames (Better Auth default) or allow Arabic?
5. Account creation/escalation: OWNER can create client accounts too? Proposal: only OWNER grants/touches OWNER/MANAGER/ACCOUNTANT; nobody changes their own role; the last OWNER cannot be demoted.
6. Session lengths: proposal SE/SK/CLIENT 30-day sliding; O/M/A/DESIGNER 12 h absolute.
7. Locale toggle: proposal user menu (staff/portal), field "المزيد", login page; persisted to `User.locale`.
8. Which settings are "money settings"? (shape decided now, keys in Phase 1).
9. Password policy: proposal min 8 chars; one-time password shown once to the admin.

### 1.4 Environment decisions

- A. Local DB: native PostgreSQL 17 (role `trust` with CREATEDB; DBs `trust`, `trust_test`) or Docker Desktop + WSL2. Dev compose port → `${DB_PORT:-5433}:5432` to avoid the clash.
- B. `git init` + GitHub remote (needed for CI and GHCR).
- C. New deps: `clsx`, `tailwind-merge`, `class-variance-authority`, `radix-ui`, `sonner`, `tw-animate-css`, `cmdk` (optional), `esbuild` (direct devDependency).

## 2. Schema delta (all in the init migration — nothing applied yet)

- `User.email String @unique` (required). Synthetic `<username>@users.trust.invalid` when no real email.
- `User.phone String? @unique`, normalised `01XXXXXXXXX` (Q4).
- `User.role` stays `String` (admin plugin writes strings) + raw SQL `CHECK ("role" IN (...))`.
- Optional: `User.lastLoginAt`, `AuditLog @@index([at])`.
- Session/Account/Verification already match Better Auth 1.7 core + username + admin.
- No rate-limit table (in-memory, single web container).
- Init migration = generated SQL + all of `constraints.sql` + role CHECK → `schema-guardian`.

## 3. Ordered tasks

### Track A — DB-free (start now)

| #   | Task                                                                         | Main files                                                                                                                                                          | Notes                                                                                                                                                  |
| --- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A1  | Permissions v2 (D1–D16) + expected table as data                             | `src/lib/auth/permissions.ts`, `permissions.expected.ts`, `permissions.test.ts`                                                                                     | `Resource { projectId?, clientId?, ownerUserId? }`, `assertCanInProject`, `isScoped`, `scopedProjectWhere`, `scopedStoreWhere`, `PROJECT_BOUND`        |
| A2  | Error mapping                                                                | `src/lib/errors.ts`, `src/lib/http/problem.ts`, `src/lib/http/route.ts`, `src/lib/actions/define-action.ts`                                                         | `toProblem` (DomainError, ZodError→422, P2002→409, P2025→404, P2034→409), `route()`, `defineAction()`                                                  |
| A3  | Storage traversal fix + test                                                 | `src/lib/storage/index.ts`, `index.test.ts`                                                                                                                         |                                                                                                                                                        |
| A4  | Worker build (esbuild bundle, ESM, `packages: external`, `server-only` shim) | `scripts/build-worker.mjs`, `src/worker/shims/server-only.ts`, `package.json`, `tsconfig.worker.json`, `vitest.config.mts`, `Dockerfile`, `docker-compose.prod.yml` | separate worker image stage with prod deps (`pnpm deploy --prod`) + Chromium                                                                           |
| A5  | Jobs lib + worker registry                                                   | `src/lib/jobs/{names,payloads,client,enqueue}.ts`, `src/worker/registry.ts`, `src/worker/handlers/heartbeat.ts`                                                     | `enqueue(name, data, { tx })` via `fromPrisma(tx)`; crons in `Africa/Cairo`                                                                            |
| A6  | i18n namespaces + parity test                                                | `src/i18n/messages/{ar,en}.json`, `messages.test.ts`                                                                                                                | `auth.*`, `nav.*`, `shell.*`, `field.nav.*`, `portal.nav.*`, `roles.*`, `users.*`, `errors.*`, `common.*`                                              |
| A7  | UI primitives (shadcn restyled, logical classes)                             | `components.json`, `src/lib/utils.ts`, `src/components/ui/*`, `src/components/providers.tsx`                                                                        | DirectionProvider, Toaster; flip directional icons                                                                                                     |
| A8  | Trust components                                                             | `src/components/trust/{page-header,status-chip,empty-state,money-text,qty-text,locale-toggle}.tsx`                                                                  | `MoneyText` takes `string \| Decimal`, never `number`                                                                                                  |
| A9  | Route decisions (pure) + proxy                                               | `src/lib/auth/routing.ts` (+test), `src/proxy.ts`                                                                                                                   | `homeFor`, `shellOf`, `decideRoute`; safe `?next=`                                                                                                     |
| A10 | Staff shell                                                                  | `src/app/(staff)/_nav.ts`, `src/components/shells/{staff-shell,staff-sidebar,top-bar}.tsx`                                                                          | sidebar on start side, 240 → 72 px, `navFor(ctx)`                                                                                                      |
| A11 | Field + portal shells                                                        | `src/app/(field)/field/_nav.ts`, `src/components/shells/{field-shell,portal-shell,portal-locked-screen}.tsx`                                                        | bottom nav 5 tabs, 48 px; pill nav                                                                                                                     |
| A12 | Shell RTL snapshot tests                                                     | `src/components/shells/__tests__/shells.test.tsx`, `src/app/(staff)/__tests__/nav.test.ts`                                                                          | ar → rtl, en → ltr, no physical classes                                                                                                                |
| A13 | Schema edits (offline validate)                                              | `prisma/schema.prisma`, `prisma/sql/constraints.sql`                                                                                                                | §2                                                                                                                                                     |
| A14 | Better Auth config                                                           | `src/lib/auth/{auth,session-policy,phone,phone-login-plugin,client}.ts`, `src/app/api/auth/[...all]/route.ts`                                                       | sign-up disabled, min password 8, username + admin + phoneLogin + nextCookies, per-role TTL hooks, login audit, rate limit on sign-in, route allowlist |

### Track B — needs a database

| #           | Task                                                                                                                   | Main files                                                                                                                           |
| ----------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| B1 [DB]     | Local DB, init migration (+constraints + role CHECK), generate, schema-guardian                                        | `.env`, `docker-compose.dev.yml`, `prisma/migrations/<ts>_init/migration.sql`                                                        |
| B2 [DB-run] | Integration harness (Testcontainers if Docker, else `TEST_DATABASE_URL` + template DB)                                 | `src/test/db.ts`, `src/test/setup.int.ts`                                                                                            |
| B3 [DB-run] | Audit lib                                                                                                              | `src/lib/audit.ts` (+int test)                                                                                                       |
| B4 [DB-run] | Ctx + shell guards + `/no-access`                                                                                      | `src/lib/auth/{session,ctx}.ts`, the three shell layouts, `src/app/page.tsx`                                                         |
| B5 [DB-run] | Login (username or phone), change-password, logout                                                                     | `src/app/(auth)/login/*`, `src/app/(auth)/change-password/*`                                                                         |
| B6 [DB-run] | Users module (create staff/client accounts, change role + revoke sessions + audit, reset password, deactivate, locale) | `src/modules/users/*`                                                                                                                |
| B7 [DB-run] | Scoped projects/store repos, portal DTO + safety helper, field store endpoint                                          | `src/modules/{projects,inventory,portal}/*`, `src/app/api/v1/field/projects/[projectId]/store/route.ts`, `src/test/portal-safety.ts` |
| B8 [DB]     | Seed: users per role (login table), 2 clients/projects/stores/members, work schedules                                  | `prisma/seed.ts`, `src/test/fixtures/*`                                                                                              |
| B9 [DB-run] | Health (`db`, worker heartbeat age)                                                                                    | `src/app/api/health/route.ts`, `src/modules/system/service.ts`                                                                       |
| B10 [DB]    | Users screen (staff)                                                                                                   | `src/app/(staff)/settings/users/page.tsx` + dialogs                                                                                  |
| B11 [DB]    | Integration tests (§4)                                                                                                 | `src/**/__tests__/*.int.test.ts`                                                                                                     |
| B12 [DB]    | E2E (1440 + 390, ar-EG)                                                                                                | `playwright.config.ts`, `e2e/*`                                                                                                      |
| B13 [git]   | CI workflow                                                                                                            | `.github/workflows/ci.yml`                                                                                                           |
| B14         | Docs: demo, STATUS, authz skill, 03-screens (D15), `.env.example`, requirements §5 answers                             |                                                                                                                                      |

Order: A1 → A14, then B1 → B14. Run `authz-auditor` and `rtl-ui-reviewer` after B6/B7.

## 4. Tests first

| Criterion                              | Test                                                                                                                                                                   | Level            |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Permission matrix                      | every role × action = `permissions.expected.ts`; project-bound action without resource denied for scoped roles; own-resource rules                                     | unit             |
| Engineer → other project's store = 403 | `assertCanInProject` denies foreign project (unit); `GET /api/v1/field/projects/p2/store` → 403, p1 → 200, nonexistent → 403 (int); e2e JSON `{code:"FORBIDDEN"}`      | unit / int / e2e |
| Scope leakage                          | projects repo list/findById per role                                                                                                                                   | int              |
| Client never sees internal data        | `toPortalProject` whitelist + snapshot + deep `expectPortalSafe`; CLIENT denied all internal actions; client → `/dashboard`, `/field` redirects, `/api/v1/field/*` 403 | unit / e2e       |
| Role change revokes sessions           | sessions deleted + `user.role.change` audit in same tx; old token → null session; escalation rules                                                                     | int              |
| RTL snapshot of shells                 | staff/field/portal render `dir=rtl`, Arabic labels, no physical classes; en → ltr; `navFor(role)`; screenshots ar @1440/@390 (CI baselines)                            | unit / e2e       |
| Routing                                | `decideRoute` table incl. open-redirect rejection                                                                                                                      | unit             |
| Auth                                   | session policy, phone normalisation (unit); sign-in by username/phone, banned rejected, sign-up/admin HTTP → 404, TTL per role, login audit (int)                      | unit / int       |
| Other                                  | `toProblem`, storage traversal, i18n parity, worker registry, audit rolls back with tx                                                                                 | unit / int       |

## 5. Risks

- Money: `MoneyText`/`QtyText` must reject `number` at type level.
- Concurrency: staff session cap causes a session write per request (fine at this scale); seed idempotent.
- Authz: proxy is optimistic (cookie cache ≤ 5 min); block Better Auth admin/sign-up HTTP endpoints; keep login over HTTP for rate limiting; 403 for nonexistent IDs; validate `?next=`; `mustChangePassword` also blocks the field API.
- RTL: shadcn ships physical classes inside `cva`; flip directional icons; Radix needs `DirectionProvider`; screenshot baselines only in CI (Linux fonts).
- Offline: iOS home-screen PWA has its own cookie jar → one more login after install (Phase 5 onboarding).
- Environment: no Docker locally; CREATEDB needed for shadow DB; port 5432 clash; `next build` standalone on Windows may hit symlink EPERM; CI blocked until git remote exists.

## 6. Demo script (→ `docs/demos/phase-0.md`)

1. `pnpm db:migrate && pnpm db:seed` → login table printed for every role.
2. `pnpm dev` + `pnpm worker:dev`; `/api/health` shows `db: ok` and a recent worker heartbeat.
3. Logged out, open `/dashboard` → `/login?next=/dashboard` in Arabic RTL.
4. Owner: staff shell, sidebar on the right, all groups; toggle English → LTR; toggle back.
5. Accountant: sidebar shows only permitted items.
6. Engineer logs in **by phone** at 390 px → `/field`, only "فيلا الشروق"; `/dashboard` → back to `/field`.
7. Engineer: other project's store API → 403 `{"code":"FORBIDDEN"}`; own → 200.
8. Client: `/portal` shows only their project; `/field`, `/dashboard` → `/portal`.
9. Owner changes the engineer's role with a reason → engineer is logged out; AuditLog has `auth.login` and `user.role.change`.
10. Reset password → one-time password shown once → login forces `/change-password`.
11. `pnpm typecheck && pnpm lint && pnpm test && pnpm test:int && pnpm test:e2e` green.
