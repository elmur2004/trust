# Phase 9 plan: dashboards, notifications, settings and hardening

Spec: `docs/modules/11-dashboards-notifications-settings.md`, plus roadmap row 9. The `spec-planner` agent planned
this phase. The defaults applied are recorded as "owner to confirm" in `docs/00-requirements.md` §5.

Definition of done (roadmap):

- restore from a backup;
- p95 < 300 ms on the dashboard queries with a 30-project seed;
- a load test at 50 users / 30 sites;
- a security pass.

## Order (as built)

**1. Migration `20261129220000_phase9_hardening`**

- `ContractorPayment.clientMutationId` (unique). Replays of a contractor payment return the first result; the same
  id with another payload is refused with 409.
- The `BackupRun` table, written by the backup container and read by the worker alert.
- An index on `Notification (userId, createdAt)`.
- `AuditLog` becomes append-only: a trigger refuses UPDATE and DELETE.
- Holidays inside an owner-approved payroll month are refused: a trigger uses `payroll_run_frozen()`.

**2. Dashboards (`src/modules/dashboards/repo.ts`, `/dashboard`)**

Each block checks its own source permission, never the role name.

- **Owner:**
  - KPI strip;
  - the cash-position hero with this month's and last month's delta;
  - projects at risk, as chips per reason;
  - 12 Cairo months of collected vs spent (a Recharts bar chart with a table fallback);
  - decisions waiting: payroll at the owner step, approvals, the top 5 stock variances.
- **Manager:**
  - unified inbox counts (approvals, reports, exceptions, custody spends, overtime);
  - today's sites (checked in, on site, missed pings, morning status per active site).
- **Accountant:**
  - invoices due this week and overdue;
  - lock suggestions;
  - custody spends to review;
  - contractor payments this month;
  - the latest payroll run.
- **Field "اليوم":** a custody balance card and an open-payslip card while the dispute window runs.
- **Inbox counts** (`approvals/repo.inboxCounts`) are SQL `GROUP BY` on the current step, so they stay exact past
  the 200-row list limit.

**3. Notifications**

- Groups per type (`notifications/events.ts`). `approvals` and `attendance` are mandatory.
- Per-user preferences per group (in-app / push).
- The bell (staff and field) polls every 60 s and on focus, and can mark items read.
- `/notifications` and `/field/notifications` hold the preferences.
- Worker `notifications.push` runs every minute: it claims unsent rows of the last 6 h with `FOR UPDATE SKIP LOCKED`
  and respects the preferences.
- Worker `notifications.prune` runs daily at 03:30.

**4. Settings**

- Grouped editor `/settings/{company,estimates,attendance,finance}`. Each key has strict zod bounds. Money keys need
  `settings.money` (owner/accountant); the rest need `settings.manage` (owner/manager). Every change is audited.
- Calendar `/settings/calendar`: holidays (refused inside a frozen payroll month) and work schedules.

**5. Audit and search**

- **Audit log `/audit`:**
  - filters by action group, entity, actor and Cairo date range;
  - pages of 50;
  - `before`/`after` payloads for the owner only.
- **Global search (Ctrl/⌘+K):**
  - covers clients, projects, estimates and catalog items;
  - each source follows the scoping of its list page;
  - returns only names and codes;
  - mixed-up Arabic spellings match (أ/إ/آ/ا، ة/ه، ى/ي، ؤ/و).

**6. Security pass**

- `next.config.ts` sets CSP (production / dev variants; OSM tiles allowed), nosniff, Referrer-Policy, frame DENY,
  Permissions-Policy (camera and geolocation self, microphone none), and no `X-Powered-By`.
- nginx:
  - sign-in limited to 10/min per IP; everything else to 20 r/s with a burst of 80;
  - HSTS, `server_tokens off`, TLS 1.2/1.3.
- `route-guards.test.ts`: every route handler calls an auth guard (allowlist: health, auth), and every
  `"use server"` export is wrapped by `defineAction`.
- `deploy/db/roles.sql`:
  - the app role `trust_app` has DML only: it cannot alter tables, disable triggers, or delete or update audit rows;
  - it owns the pg-boss schema;
  - statement timeout 15 s, idle-in-transaction timeout 60 s.
- Tested on a scratch database: the worker and the bootstrap run as `trust_app`; ALTER, DISABLE TRIGGER, DELETE on
  the audit log and DROP are all refused.

**7. Backups**

- `deploy/backup/backup.sh` (nightly):
  - the dump and a per-table row-count manifest are read from **one exported snapshot**;
  - plus globals, then restic offsite;
  - retention 30 daily and 12 monthly;
  - a `BackupRun` row for every run.
- `deploy/backup/verify.sh` (weekly):
  - restores the latest offsite dump into a scratch DB and compares the row counts with the manifest;
  - runs `deploy/backup/sanity.sql` (ledger identities).
- Worker `backup.verify`: every day at 09:00 it alerts the owner when the last good nightly run is older than 26 h,
  or the last good verify is older than 8 days.
- `scripts/backup/restore-drill.sh`: dump → restore → compare → sanity → drop. Passed in 9 s on the demo data (99
  tables).
- An owner-preserving full restore (the pg-boss tables belong to `trust_app`) was also tested.

**8. Production**

- `docker-compose.prod.yml`:
  - `IMAGE_PREFIX`/`TAG` from `.env.production`;
  - migrations as the owner (`MIGRATE_DATABASE_URL`), the app as `trust_app`;
  - health checks for web and the worker (the heartbeat touches `/tmp/trust-worker-alive`);
  - log rotation;
  - the DB is not published;
  - worker grace period and shm for Chromium.
- `Dockerfile`:
  - web and worker run as `node`;
  - Playwright browsers in a shared path;
  - the worker image now carries `public/fonts` and `public/brand`, which PDFs need (they were missing).
- `.env.production.example`; `docs/runbook.md` (first deploy, deploys and rollback, health and logs, backups, full
  restore, load checks, VAPID).
- `scripts/ops/bootstrap.ts` → `dist/worker/bootstrap.mjs`: reference data (`prisma/seed-core.ts`, shared with the
  demo seed) plus the first OWNER account, with a one-time password. It is idempotent.

**9. Performance**

- `scripts/perf/seed-scale.ts` builds 30 projects, 50 users, a year of costs, invoices and payments through the
  services, and bulk attendance, morning statuses, notifications and 50 k audit rows.
- `scripts/perf/dashboard-queries.ts` reports p50/p95 and fails at a p95 of 300 ms.
- `scripts/perf/load.mjs` is a dependency-free HTTP load runner. It signs in each role once, then drives N virtual
  users over the busiest screens.

**10. Tests**

- Unit: `lastMonths`, notification groups and safe URLs, `arabicPattern`, route guards.
- Integration: `dashboards/__tests__/phase9.int.test.ts` (7). It covers:
  - the owner board against the ledgers across a Cairo month boundary;
  - the risk reasons;
  - exact inbox counts past 200;
  - mandatory notification groups, muting, and reading only one's own rows;
  - settings permissions and bounds;
  - a holiday in an approved month refused;
  - audit filters and payloads owner-only;
  - search scoping and Arabic spellings.

**11. Reviews:** schema-guardian, authz-auditor, rtl-ui-reviewer, ledger-money-reviewer.

## Review fixes (schema-guardian, authz-auditor, ledger-money-reviewer, rtl-ui-reviewer)

No blockers were found. The should-fix items are all fixed.

- **Boards by permission:** the manager no longer gets the owner board.
- **Money and dashboards:**
  - the accountant's "due this week" total covers every due invoice (it counted only the 10 listed), and the
    window is 7 days, not 8;
  - "negative position" uses the lock engine's tolerance, and handed-over projects count for the money reasons;
  - "silent site" is today's open SILENT_SITE exception (it flagged every site on Fridays and before 07:35).
- **Security and access:**
  - notification links use the sign-in `next` validator (rejects backslash and control-character tricks), and the
    service worker refuses other origins;
  - deactivated accounts get no push, and their subscriptions are disabled;
  - `/api/notifications` answers 423 to a client whose portal is locked;
  - an empty settings save needs a settings permission;
  - `/notifications` is a staff route.
- **Search, audit and payments:**
  - search escapes LIKE wildcards (Prisma's `contains` does not), and the project scope is applied after a
    generous match cap;
  - the audit "to" day includes its last minute;
  - a contractor payment replay must match the author, date and method too.
- **Database and backups:**
  - the DB session is pinned to UTC (`src/lib/db.ts`), and URL `options` are merged instead of replaced;
  - `trust_app` has no access to `_prisma_migrations` and cannot write `BackupRun`;
  - the worker gets a 10-minute statement timeout, and migrations a 5-second lock timeout;
  - migration `20261129230000_phase9_review` adds partial indexes for the push and prune jobs and a `BackupRun`
    consistency CHECK;
  - `sanity.sql` now checks the stock ledger against movements, allocations ≤ payment, cost reversals, LABOR cost
    vs contractor payments, payslip totals vs lines and run totals vs payslips. It was proven to catch tampering;
  - the manifest lists every trigger by name, so a restore that lost a guard fails;
  - backup error messages go in as psql variables;
  - a re-run of the reference seed never re-adds holidays the office deleted;
  - the bootstrap takes a lock so two runs can't create two owners.
- **Tests:** `route-guards.test.ts` strips comments, sees every `"use server"` file, refuses re-exports and inline
  server functions, and asserts it really found the files.
- **UI:**
  - the hero card stays readable when the position is negative (no red on gold; a "المركز بالسالب" chip);
  - the command palette has full combobox ARIA, a live region, abort of stale answers, loading and error states,
    and an icon trigger on phones;
  - the bell has loading, error and retry states, an unread dot and announcements;
  - notification preferences have loading, error and retry states and 48 px targets;
  - holidays have an empty state and a confirmation before removal;
  - read-only settings say who can change them;
  - the chart has an empty state and Arabic "ألف" ticks;
  - Arabic copy fixes (days of the week, audit headers and all entity names, ping wording, ج.م, an afternoon
    greeting).

## Bugs found while building this phase

- `auditFacets` queried `"User"`, but the table is `"user"` (Better Auth `@@map`), so the audit page would crash. Fixed,
  and now covered by the integration test.
- Collected-by-month grouped the `receivedAt` timestamp in the session time zone. Contractor payments "this month"
  started at a hard-coded `+02:00`, which is wrong during Egyptian summer time. Both now use
  `cairoTimeToUtc(...)` / `AT TIME ZONE 'Africa/Cairo'`.
- The worker image had no fonts or logo for the PDFs.
- pg-boss's `CREATE SCHEMA IF NOT EXISTS` fails for a role without CREATE on the database, even when the schema
  exists. The worker now passes `createSchema: false` when the schema is already there.

## Results

- Dashboard queries: 30 projects, 50 users; 8.5 k cost entries, 305 invoices, 13.9 k attendance days, 51 k audit rows;
  60 warm runs each.

  | Query                 | p50 ms | p95 ms |
  | --------------------- | ------ | ------ |
  | ownerBoard            | 20     | 50     |
  | managerBoard          | 5      | 19     |
  | accountantBoard       | 5      | 14     |
  | approval counts       | 1      | 1      |
  | audit page / filtered | 8 / 12 | 9 / 13 |
  | search                | 3      | 6      |
  | bell                  | 3      | 6      |

  No new index was needed.

- HTTP load: see `docs/STATUS.md` (run against the production build in the final regression).

## Defaults (owner to confirm)

| #   | Question                                     | Default applied                                                                                                                                                                                                                                                                                                                                                          |
| --- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Q1  | What does the owner's KPI strip show?        | Active projects, collected and spent this month, receivables (open on issued invoices), the pipeline (sent estimate versions and their total), today's open attendance exceptions.                                                                                                                                                                                       |
| Q2  | What counts as "collected"?                  | Live (not voided) payment allocations to project invoices, by the payment's received date in Cairo. Unallocated credit is not "collected" for a project. Consequence: credit allocated in a later month moves the amount back into the month it was received, and voiding a payment removes it from that month; cost reversals, by contrast, are dated when they happen. |
| Q3  | When is a project "behind schedule"?         | Its planned end date has passed and it is not handed over.                                                                                                                                                                                                                                                                                                               |
| Q4  | Which stock variances reach the owner board? | No amount threshold: the 5 pending variances with the largest over-cost.                                                                                                                                                                                                                                                                                                 |
| Q5  | What do we owe contractors?                  | It cannot be computed (work logs hold quantities, not agreed prices). The board shows contractor payments this month instead.                                                                                                                                                                                                                                            |
| Q6  | Who sees which board?                        | The owner sees all three boards. The manager sees only the manager board (inbox, today's sites, overdue follow-ups), not the company cash position or the per-project positions. The accountant sees only the accounts board. Permissions `dashboard.owner` / `dashboard.manager` / `dashboard.accounts`.                                                                |
| Q6b | Which settings count as money settings?      | Supervision %, `finance.*`, `payroll.*`, and the keys that change pay or a cash control: `attendance.graceLateMin`, `attendance.travelCountsAsWork`, `attendance.travelCapMin`, `custody.requireReceiptPhoto`. Money settings are edited by the owner and the accountant, the rest by the owner and the manager.                                                         |
| Q7  | Which notifications can't be turned off?     | Approvals and attendance (pings, the morning reminder).                                                                                                                                                                                                                                                                                                                  |
| Q8  | How long are notifications kept?             | Read notifications 180 days; disabled push subscriptions 30 days.                                                                                                                                                                                                                                                                                                        |
| Q9  | Bell freshness                               | Polling every 60 s and on window focus. Push is the real-time channel.                                                                                                                                                                                                                                                                                                   |
| Q10 | Document numbering settings                  | View only. Not built in this phase: numbers keep their current format.                                                                                                                                                                                                                                                                                                   |
| Q11 | Can the logo be changed from settings?       | No. The logo ships with the app until the owner sends the vector logo.                                                                                                                                                                                                                                                                                                   |
| Q12 | Global search                                | Built (Ctrl/⌘+K) for clients, projects, estimates and catalog items.                                                                                                                                                                                                                                                                                                     |
| Q13 | Excel export of every table                  | Not built. Existing exports stay: payroll bank/cash/summary, the catalog. Owner to say which tables need one.                                                                                                                                                                                                                                                            |
| Q14 | Who sees the audit payloads (before/after)?  | The owner only. The manager sees who did what, and when.                                                                                                                                                                                                                                                                                                                 |
| Q15 | Backup target                                | RPO ≤ 24 h: a nightly dump plus restic to S3-compatible offsite storage. **Provider still open** (Backblaze / Wasabi / Contabo Object Storage).                                                                                                                                                                                                                          |
| Q16 | Map tiles                                    | OpenStreetMap tiles are allowed in the CSP (the geofence map).                                                                                                                                                                                                                                                                                                           |
| Q17 | Production data on day one                   | Production starts empty (bootstrap: reference data + the owner). No migration of old spreadsheets in this phase.                                                                                                                                                                                                                                                         |

Push delivery is a worker cron that polls every minute rather than an enqueue inside each transaction. This is a
technical decision: a crash between commit and enqueue can't lose a push.
