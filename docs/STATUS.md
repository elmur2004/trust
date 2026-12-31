# STATUS

_Update at the end of every task._

## Current phase

**All phases (0–9) done** (2026-11-29). Phase 9 — Dashboards, notifications, settings and hardening: done. Defaults applied without owner answers are in `docs/00-requirements.md` §5 (Phase 0–9 decisions — owner to confirm). Git on `main`, pushed to `origin` = `https://github.com/elmur2004/trust.git` (first commit 2026-11-29).

## Take-off workbooks, pictures and the new estimate document (2026-12-31)

The owner shared the folder a project is measured and priced in: TRUST had to hold such a project, the estimate had to
come out of it as automatically as possible, and its design had to be "very modern, very creative". Findings and
defaults: `docs/00-requirements.md` §5 "Take-off workbooks, pictures and the new estimate document (2026-12-31)".

**Built**

- **The office's take-off workbook makes the estimate**: "new estimate" and the take-off page read it. Walls measured
  room by room become rooms with their own openings; every other table becomes a measure sheet; each line finds what it
  is measured from. Totals the file got wrong are listed and not copied.
- **Measure sheets (كشوف الحصر)**: lists of pieces with their sizes for what is not measured by the room.
- **Floors**: rooms stand by floor, fold away, and a typical floor is entered once with the number of floors like it.
- **A new document for the client**: a cover with a plan drawn from the rooms (or a picture), the estimate at a glance,
  the works, and a sheet to sign. Pictures under the sections. Versions already sent keep the file they were sent with.
- **Excel** drawn again: ready to print on A4, the measure sheets in the office's copy with live totals.
- **Contractors**: a percent held back until the hand-over (خصم لحين التسليم) in the account of their work.
- **Hidden rows of an Excel estimate** are marked, like the lines repeated under one section, and each line can be left out
  before it is written: a sheet's total holds them, and its paper does not show them.
- **Each surface in one line**: the first guesses look at all the lines of the estimate together. Floors one line lays are
  left out of another's "walls and floors", tiles that name no floors go where no other floor is, doors are counted from
  the list of the doors without the apartment's own. A floor in two lines, or in none, is said beside the line, and one
  filter shows only what needs a look.
- **Prices of an imported template** are the ones its estimates get, until an item is given a new price in the catalog;
  the same words at two prices in one file are two items.

**Checked against the owner's files** (kept out of the repository): the apartment that came with both its take-off and
its estimate. The estimate became the template (its prices and lump sums), the take-off file alone gave the quantities.
Of 90 lines, 65 kept their quantity and 25 were measured again. The direct cost came within 0.2 % of the old one, and line
by line the differences add up to less than 1 %. Two lines come at zero and are marked: the take-off does not hold them.

**Found and fixed on the way**

- A copy for another client, and a template saved from an estimate, carried the first client's rooms, which are drawn on
  the cover of the document, the quantities they gave, and the notes written to that client. All of it stays behind now,
  and changing the client of an estimate that holds pictures, rooms, materials or notes asks first.
- An estimate made from an imported template took the catalog's older price wherever the item was known already, and the
  first of two prices where a file had the same words twice; nothing said so. A price typed on a template is kept too.
- The price-list import could give a new price to the wrong one of two items with the same name: it goes by the category,
  or asks for the code.
- A line kept the quantity of rooms or a sheet that were no longer there, or whose sheet was emptied; it goes to zero and
  keeps the version in draft.
- Two baths on one floor were taken for a floor that repeats twice: the repeat is a number of the floor itself now, taken
  when its name is written, not at every letter.
- Reading Excel: a formula that comes to zero was read as text, a subtotal without a word beside it as one more row, and
  the size limit could be passed by a file that lies about itself; .csv had no limit. A fingerprint file with one cell far
  to the right filled the memory.
- Reading .csv: codes lost their leading zeros and 03-04-2026 was guessed to be the 4th of March; cells are read as they
  are written.
- Two rooms of one name were mixed up when their file was read again, and replacing a unit by another kept what was
  typed by hand for the first.
- Figures larger than a column holds were an error of the server; they are said to be too large.
- File fields spoke the browser's language, and a workbook corrected and picked again was not read again.
- PDFs: titles that start a page left their marks at the foot of the page before, the header was on the first page only,
  the currency was printed on the wrong side of the figure, and the headline font was stored as one drawing per letter
  (the files are up to four times smaller now, and their text is text).
- Lists on a phone: labels ran into each other with text at 200 %, and an invoice with two states covered its number.
- The import page said "in the file" without the total it was about: a figure given to a text that has no place for it is
  not drawn. `i18n/used-keys.test.ts` checks every such text now.
- The seed wrote sizes into measure sheets where their unit does not count them; the server refuses that now.

**Database**: `20261231090000_measure_sheets`.

**Checks (2026-12-31)**

- Lint, formatting and typecheck clean; the production build passes; a fresh database migrates and seeds.
- 1,506 unit tests, 7 PDF tests and the full integration suite in four parts (140 + 185 + 98 + 116) pass, with the
  ledger reconciliation after every integration file.
- All 63 browser tests pass in one run, on the production build with a fresh database.
- The owner's files went through the screens at 1440, 390 and 320 px, and at 390 px with text at 200 %: nothing runs off
  the page. Every page of the client's PDF was looked at.
- `schema-guardian`, `ledger-money-reviewer`, `authz-auditor` and `rtl-ui-reviewer` ran on the change; their findings are
  fixed.

**Left**

- Reading a workbook knows the words of the files seen so far. A tab it does not understand is listed as "nothing read
  from it"; its numbers can be pasted into a measure sheet.
- Plumbing and electricity points are not in the office's take-off, so lines measured by points stay at zero until typed.
- A template saved before this version may hold a note written to one client beside a line; look through them once.

## Fast estimate, icon launcher and three owner decisions (2026-12-27)

The owner sent the revised-estimate workbook of a real apartment and asked for everything in it to be possible in TRUST,
so that an estimate comes out as fast as possible for any client; and for icons "like Odoo" instead of the side menu.
Decisions and defaults: `docs/00-requirements.md` §5 "Fast estimate and the icon launcher (2026-12-27)".

**Built**

- **Take-off (الحصر)**: rooms once, and the quantities, materials and total of every linked line follow. Templates and
  catalog items carry the rule, so a new client needs room sizes only.
- **From Excel**: `/estimates/import` turns an office's sheet into a template or an estimate, with a preview, the total
  read, and every row it left out or that does not add up.
- **What the client buys**: a register of papers, returns, deposits and payments per estimate; their value lands on the
  lines, apart from what is owed to the company.
- **Comparing versions** line by line, and **Excel out** with live formulas (a client copy and an office copy).
- **Launcher**: `/home` and `/home/[app]`; the side menu is gone.
- **Owner decisions**: supplier credit notes beside full bills; overtime keeps the schedule it was recorded under;
  zero-price preparation quotations.

**Found and fixed on the way**

- `lib/xlsx-read.ts`: the three importers opened any .xlsx without a limit on what it unpacks to.
- Copy missing on the CRM tables and the bills page; `i18n/used-keys.test.ts` now checks every key used in code.
- Long options in a select ran under its arrow; the top bar overlapped on a phone with text at 200%.

**Database**: `20261227090000_credit_notes_overtime_schedule`, `20261227150000_fast_estimate`.

**Checks (2026-12-27)**

- Shipped together with the work of 2026-12-31 above and checked with it. The same four reviewers ran on this part on
  its own, and their findings are fixed.

**Left**

- Overtime paid without a request (a policy setting) is not recorded anywhere, so it still follows the current schedule.
- New screens without their own e2e spec: credit notes, leave and manual days, field visits, client files, exports.
- A real iPhone and Android phone, a real screen reader, address search against the live service, and the Dokploy
  deployment (not visible from this machine). `scripts/perf/dashboard-queries.ts` was not rerun.

## Completion of the phase-1 scope (2026-12-26)

Every gap the specs still had before go-live was built, tests first. Defaults applied without an owner answer, and the
questions they raise: `docs/00-requirements.md` §5 "Completion (2026-12-23)".

**Built**

- **Estimates and quotations**: copy for another client, acceptance note and file, scheduled prices, archive and Excel
  export in the catalog, preparation-fee gate, discount reason only when ticked; quotation versions, cancel and payment
  status; what is typed but not saved goes with the send.
- **Clients**: files, visits on the phone (`/field/visits`), portal account from the client's page.
- **Projects and stores**: address search and geofence map, cancelling a project, contractor receipts and accepted
  quantities; photo and signature on stock movements, returned requests, history per material; supplier bills
  (`/finance/bills`) and contractor payments of every site.
- **Attendance and payroll**: leave records, days corrected by hand, phones per person, overtime with its measured
  time, evidence pages, own payslip for office staff, deleting a run that was never approved.
- **Finance, custody, portal**: payment plan editing, payment requests, lock overrides, editing a pending spend, custody
  statement; portal home with stage, documents and notifications.
- **Chats, media, platform**: files, mentions and unread counts (`/chats`), section galleries, Excel exports, audit log
  with record names, settings screens, dashboards for each role, offline reading in the field app.

**Money rules corrected by the last reviews**

- Supplier bills replay the store's movements at the moving average (`src/modules/inventory/valuation.ts`): goods the
  supplier took back are not taken off twice, the order of bills does not matter, and voiding leaves no trace.
- A disputed custody deduction leaves the rest held as custody; it used to be credited in full and refunded too.

**Database**: `20261223100000_completion_enums`, `20261223101000_completion`. Also run on a database at the previous
migration that held data: no row lost, no drift from the schema, no trigger left disabled. Rollback note:
`docs/runbook.md`.

**Checks (2026-12-26)**

- Lint and typecheck clean; production build passes; a fresh database migrates and seeds twice.
- 1122 unit tests, 7 PDF tests and the full integration suite in four parts (109 + 175 + 85 + 111) pass, with the
  ledger reconciliation after every integration file.
- Browser tests on the production build with a fresh database: every scenario passes, but not all in one run. The full
  run gave 51 passed, 5 failed, 1 not run. One failure was a connection reset; the others were specs that sent an old
  emulated position, their follow-ons, and the phone-setup screen. No app code changed; the specs did, and those
  scenarios then passed on fresh databases.
- `links.spec.ts` opens every link each of the seven roles can reach.
- `ledger-money-reviewer` and `authz-auditor` ran on the change; their findings are fixed.

**Left**

- New screens without their own e2e spec (integration, unit and link tests cover them): supplier bills, leave and manual
  days, field visits, client files, exports, project cancel, portal documents.
- A real iPhone and Android phone, a real screen reader, and address search against the live service.
- `scripts/perf/dashboard-queries.ts` was not rerun after the dashboards gained queries.
- The Dokploy deployment cannot be seen from this machine.

## Business-logic and money audit (2026-12-20)

Every stored figure and business rule was tested against the specs; each bug below has a test that failed before its fix. Decisions and the 15 questions it raised for the owner: `docs/00-requirements.md` §5 "Business-logic and money audit".

**How it was tested**

- `src/lib/money.oracle.test.ts`: every formula in `money.ts` recomputed with exact integer arithmetic (BigInt) on random inputs (line totals, estimate totals, BOM, quotations, change orders, payment terms, allocations, custody, stock value, over-plan, unit conversions, payroll rates/proration/totals, margin, formatting).
- `src/test/ledger-reconcile.ts`: recomputes every stored total from its rows (estimates, sections, BOM, quotations, change orders, invoices and allocations, payslips and runs, stock movements/balances/plans/variances/cost entries, custody balances and settlements, contractor payments). It runs after **every** integration test file (`src/test/setup.int.ts`) and fails the file on any mismatch. It also passes on a fresh seed and on the database after the whole e2e run.
- Four `ledger-money-reviewer` passes (estimates/change orders, stock, payroll/attendance, finance/custody), then one more on the fixes; `schema-guardian` on the migration.

**Fixed (22)**

- Money: hourly/overtime rate lost a piastre at an exact half (multiply first, divide once); a 0% payment term could get a negative amount; "12,5" was read as 125 and "0,500" as 500 (now refused; "1,250" still 1250).
- Estimates and change orders: editing a line, several lines, or several orders could remove more than an estimate line has (now capped across approved orders, on add, edit, submit and approval); a catalog item with no regional price was added at 0; an expired estimate could be recorded as accepted; two managers on the same estimate line could deadlock (`FOR NO KEY UPDATE`).
- Stock: a worker return into an emptied store came back at 0 (now at what it left for); the variance request showed the estimate's price instead of the delivery's cost; an approved overrun vanished from the store tab; the planned unit cost was diluted by client-supplied lines.
- Payroll and attendance: an absence on a weekend, holiday or attended day was deducted; a manager-closed session counted as a real check-out for overtime; the owner could approve a month before it ended; a lone check-out was a "late arrival".
- Finance and custody: paying the lock card's amount could leave the portal locked (the locked invoice is now paid first); the portal showed the whole payment instead of the project's share; credit could not return to an invoice the same payment had touched (migration `20261220120000_allocation_repeat_pair`: the unique pair became a plain index); an open lock suggestion kept a stale amount; the "payment recorded" notification was never sent; a custody spend was accepted on a site that has not started or is closed, and a project could be closed with spends pending.

**Checks on the final code**: `pnpm typecheck` ✓ · `pnpm lint` ✓ · `pnpm test` 897 ✓ · `pnpm test:int` 189 ✓ (with the ledger check after each of the 21 files) · `pnpm test:pdf` 5 ✓ · `pnpm build` ✓ · `pnpm test:e2e` 46 ✓ on the production build against a fresh seeded database (the three one-shot specs were rerun on a second fresh database after the last fixes).

**After deploy**: a payroll run that is in review when this ships must be recomputed once (the inputs hash now includes "attended that day").

## UI/UX overhaul of the whole product (done 2026-12-20)

Every screen of the three shells was captured, measured and reworked on shared pieces; rules are in
`design/DESIGN_SYSTEM.md` §5–§7 (6.1 shared pieces, 6.2 overlays). No schema change, no new dependency, no change to a
business rule.

- **Shared**:
  - button hierarchy (one primary per task; `tonal`, `quiet-danger`);
  - tables that become cards on phones or scroll with a pinned column; URL filters, month stepper, filtered-empty state;
  - `useConfirm` instead of `window.confirm`; `MoreMenu`; `SelectionBar`; one date and one money format.
- **Screens**: sign-in, dashboards, clients and client profile, estimates, catalog, project overview, store, team, change
  orders, invoices, payroll run and payslip, month sheet, employee page, field app, client portal.
- **Client portal home** now shows the latest approved photos, change orders waiting for the client, and the next payment.
  The next payment skips a milestone that already has an issued invoice, so the same money is not listed twice.
- **Found and fixed by the final checks**:
  - closing a dialog lost the keyboard's place; "reduce motion" was ignored by dialogs;
  - the save button of long forms was below the screen on phones;
  - text ran out of cards at 320 px, and most pages scrolled sideways with the text at 200%.
- **Checks** (production build, fresh seed):
  - 138 captures (64 screens at 1440 px, 74 at 390 px): no sideways scroll, one `h1` each, no axe violation, no forced capitals;
  - all 74 phone screens at 320 px: nothing overflows;
  - 12 dialogs at 1440 and 360 px by keyboard: focus goes in, stays, and returns;
  - unit 839/839, integration 167/167, PDF 5/5; typecheck, lint, web and worker builds clean;
  - e2e 43/43 on a fresh seed (33 desktop, 10 mobile). `e2e/dialogs.spec.ts` is new. `payroll.field.mobile` skips itself
    unless `payroll.spec` ran first on the same database, so it was run after the desktop suite.
- **Reviews**: `rtl-ui-reviewer` (16 findings, all handled) and `authz-auditor` (no finding; its suggested tests were added),
  both before the last round of dialog and narrow-screen fixes.
- **Second round (2026-12-20)**, the items the first report left open:
  - **Dates**: every native date and time field is now `ui/date-input`: typed dd/mm/yyyy (Arabic digits and short years too)
    or picked from our own Saturday-first calendar. Lint rejects `type="date"` and its relatives. Five places that still
    printed yyyy-mm-dd (recurring tasks, quotation validity, late report link, fingerprint preview, missing-report
    notification) use dd/mm/yyyy. The date in chats and in the notification bell, whose parts were shuffled in Arabic, uses
    `DateText`.
  - **Pages the first round had missed**: the capture list had left out 14 pages (the four settings forms, catalog
    categories, contractors, suppliers and units, a field chat and payslip, change password, no access, offline, not
    found). They are measured now: 164 captures (76 at 1440 px, 88 at 390 px), and all 88 phone screens at 320 px and with
    the text at 200%. Nothing scrolls sideways, one `h1` each, no axe violation.
  - Removing a holiday used its own dialog and lost the keyboard's place; it uses `useConfirm` now.
  - **CI**: both runs on GitHub had failed at `db:generate`, because `prisma.config.ts` needs `DATABASE_URL`. A run of the
    same steps in a clean clone showed a second cause behind it: the e2e job never started the worker, so `/api/pdf`
    answered 500. `.github/workflows/ci.yml` now sets a placeholder address and starts the worker.
  - **Safari engine**: sign-in, menu, calendar in a dialog, day filter, project tabs, the five field tabs and the client
    portal were driven on WebKit (iPhone 15 profile) and on an Android profile, and 74 phone screens were measured on it.
  - **Reviews**: `authz-auditor` found no regression (one old latent risk closed: the portal sends only the caption written
    for the client, never the photo's own note). `rtl-ui-reviewer` had 8 findings; 7 are fixed, among them an edited short
    year that was saved as the old date. The eighth (28 px day cells on a phone held sideways, above the 24 px minimum) stays.
  - Hints and errors of a `Field` are now read out together with its input.
  - **Field app without signal** (asked for on 2026-12-20): what is queued is sent at once when the signal
    comes back or the app is opened, and within 30 s when the phone never reported the loss. Before, it could wait up to
    five minutes. A server in trouble is still given growing pauses (`src/field/outbox/outbox.ts`, 9 unit tests).
    The trial with the network really cut also found an old bug, there since phase 5: once the phone knew it was offline,
    the second try to send froze the page in an endless loop. Nothing queued was lost, but the app had to be closed and
    opened again. Fixed, with a unit test and an e2e that cuts the network (the earlier e2e only pretended).
  - **Checks**: unit 873/873, integration 167/167, PDF 5/5; typecheck and lint clean; the steps of the CI file in a clean clone
    with one database and the worker, e2e 46/46 (36 desktop, 10 mobile); 12 dialogs by keyboard at 1440 and 360 px.
- **CI**: first green run on GitHub on 2026-12-20, for `afa8b93` (typecheck, lint, unit, integration, e2e).
- **Left**:
  - the GitHub repo is public and holds a client's estimate (PDF), a price sheet (xlsx) and the meeting transcript: owner to
    decide on making it private (Dokploy then needs its own access to it);
  - a real iPhone/Android and a real screen reader. On the iPhone look at words with tanwin ("جزئيًا"): Playwright's WebKit
    for Windows draws them above the line, with the system fonts too, so it may be that build only;
  - the project store list is long on phones in the demo, because the seed marks every material as low.

## Dokploy deploy (2026-11-30)

- `docker-compose.dokploy.yml`: the whole stack as one Dokploy Compose service built from the repo (db → migrate →
  db-roles → web + worker, plus backup). The worker runs the idempotent bootstrap (reference data + first owner) on
  start. `scripts/ops/dokploy-env.mjs <domain>` prints the Environment block with fresh secrets. Steps: runbook §10.
- Dockerfile: new `db-roles` target (applies `deploy/db/roles.sql`); `/data/media` owned by `node` in web and
  worker (named volume); placeholder `DATABASE_URL` for `prisma generate` at build time (the build failed without
  it); `.dockerignore` (no `.env`, `node_modules` or build output in the context).
- Backup image fixes (it had never built): `alpine:3.21` (3.20 has no `postgresql17-client`); busybox `crond`
  (dcron exits as PID 1: `setpgid: Operation not permitted`); `psql -q` in backup/verify, because the captured
  run id included `INSERT 0 1`, so no `BackupRun` row was ever closed and the overdue alert would always fire.
- Verified locally with Docker (2026-11-30): clean build; migrations + roles; owner bootstrap; sign-in 200;
  `/api/health` ok with the worker heartbeat; Chromium PDF in the worker; web and worker both write the media
  volume; nightly backup + weekly verify against a local restic repo, both recorded `ok = true`.
- Not verified: Traefik/Let's Encrypt on the real Dokploy server, and S3 for restic (owner to provide).

## Phase 9 — Dashboards, notifications, settings, hardening (done 2026-11-29)

- **Schema**:
  - `phase9_hardening`:
    - `ContractorPayment.clientMutationId`;
    - `BackupRun`;
    - a `Notification (userId, createdAt)` index;
    - `AuditLog` append-only (trigger);
    - holidays refused inside an owner-approved payroll month (trigger).
  - `phase9_review`: partial indexes for the push and prune jobs; a `BackupRun` consistency CHECK.
- **Dashboards** (`/dashboard`, each board by its own permission: `dashboard.owner` / `.manager` / `.accounts`):
  - **owner:**
    - KPIs, the cash-position hero and 12 Cairo months collected vs spent;
    - projects at risk: negative below the lock tolerance, overdue, variance, silent site, behind schedule, portal
      locked;
    - decisions waiting.
  - **manager:** exact inbox counts (SQL), today's sites and attendance.
  - **accountant:** due this week (total over all), overdue, lock suggestions, custody, contractor payments, payroll.
  - **field اليوم:** custody balance and the open-payslip card.
- **Notifications**:
  - groups with mandatory approvals and attendance;
  - per-group in-app/push preferences;
  - the bell (staff and field) with loading, error and retry states;
  - `notifications.push` every minute (SKIP LOCKED, preferences, never to deactivated accounts) and
    `notifications.prune` daily;
  - links validated like the sign-in `next`, and the service worker refuses other origins;
  - `/api/notifications` answers 423 to a client whose portal is locked.
- **Settings**:
  - the grouped editor (company, estimates, attendance, finance) with strict bounds per key;
  - money keys (including the pay-affecting attendance/custody keys) for the owner and the accountant, the rest for
    the owner and the manager;
  - read-only fields say who can change them;
  - the calendar (holidays with confirmation; schedules).
- **Audit log** (`/audit`): filters by group, entity, actor and Cairo day range; pages of 50; payloads for the owner
  only; Arabic names for every entity.
- **Search** (Ctrl/⌘+K, plus an icon on phones):
  - clients, projects, estimates and catalog items, scoped like the list pages;
  - Arabic spellings match, and LIKE wildcards are literal;
  - full combobox ARIA and stale answers aborted.
- **Security**:
  - CSP and security headers (checked on the production build);
  - nginx rate limits, HSTS, TLS 1.2/1.3;
  - `route-guards.test.ts`: every handler authenticates and every server action is wrapped, comments stripped;
  - the DB session is pinned to UTC;
  - `deploy/db/roles.sql`: `trust_app` gets DML only, with no UPDATE/DELETE on the audit log and no write on
    migrations or backups. Tested: the worker and the bootstrap run as `trust_app`; ALTER, DISABLE TRIGGER, DELETE
    on the audit log and DROP are refused.
- **Backups**:
  - nightly dump plus manifest (row counts and every trigger) from one snapshot, restic offsite, a `BackupRun` row;
  - a weekly verify (restore, manifest diff, `sanity.sql`);
  - a daily worker alert when a backup or verify is overdue;
  - `sanity.sql` covers the stock ledger, allocations, cost reversals, LABOR vs contractor payments, custody, and
    payslip and run totals. It was proven to catch tampering;
  - **restore drill passed** (`bash scripts/backup/restore-drill.sh trust`, 8 s);
  - an owner-preserving full restore was tested.
- **Production**:
  - `docker-compose.prod.yml`:
    - `IMAGE_PREFIX`/`TAG`;
    - migrations as the owner with a lock timeout;
    - the app as `trust_app`, and the worker with a 10 min statement timeout;
    - health checks for web and the worker (heartbeat file), log rotation, no DB port.
  - `Dockerfile`: non-root, and the worker image now has the PDF fonts and logo.
  - `.env.production.example`; `docs/runbook.md`.
  - `scripts/ops/bootstrap.ts` (reference data plus the first owner, one-time password, locked against double
    runs).
- **Performance** (DoD):
  - `scripts/perf/seed-scale.ts`: 30 projects, 50 users, a year of data, 51 k audit rows.
  - `scripts/perf/dashboard-queries.ts`: every p95 < 300 ms. Owner board p95 50 ms, manager 19, accountant 14,
    approval counts 1, audit 9/13, search 6, bell 6. No new index needed.
  - `scripts/perf/load.mjs` against the production build on this laptop (one Node process plus Postgres):
    - 50 virtual users with no think time: 1,887 requests in 60 s, **0 errors**, about 31 req/s (the
      single-process ceiling); pages queue to a p50 of about 2 s at that saturation;
    - unqueued (5 users): owner dashboard page p50 266 / p95 309 ms; field today 208 / 244; APIs about 90 ms.
    - 50 real users (one request every ~10 s) is about 5 req/s. Repeat from a second machine against staging (runbook §7).
- **Tests**:
  - unit 828;
  - integration 164 (phase 9: 8, covering the boards against the ledgers across a Cairo month boundary, the
    tolerance, exact inbox counts past 200, notification rules, settings permissions, the frozen-month holiday,
    audit, search scoping and wildcards, the contractor payment replay);
  - e2e **40/40** on a freshly seeded DB against the production build (both viewports). The run caught three stale
    specs, now fixed: the payroll "علّم كمحلول" button label (renamed in the Phase 8 copy review), and a one-project
    client landing on `/portal/<id>` (Phase 7);
  - pdf 5/5; build and worker build OK; typecheck and lint clean;
  - restore drill on the post-e2e DB passed (99 tables, 74 triggers, every sanity check 0).
- **Reviews**:
  - schema-guardian, authz-auditor, ledger-money-reviewer, rtl-ui-reviewer: no blockers. Every should-fix item is
    fixed (list in `docs/plans/phase-9.md` §Review fixes).
  - rtl-ui's one blocker (negative position unreadable on the gold hero card) is fixed.
- **Follow-ups**:
  - Excel export of every table (Q13): the owner names the tables.
  - Numbering settings and an editable logo (Q10/Q11).
  - Offsite storage provider (Q15). Load test from a second machine against staging.
  - The audit facet queries (`SELECT DISTINCT` over the log) will slow as the log grows: cache or pre-aggregate
    later.

## Phase 8 — Payroll (done 2026-11-29)

- **Schema**:
  - `phase8_payroll`:
    - Employee bank fields; salary history checked, insert-only and frozen.
    - Run provenance and a full transition trigger.
    - Payslip hash, anomalies and totals CHECK; line keys and values CHECK.
    - `PayrollComment` and `PayrollAdjustment`; dispute author/outcome, one pending per line, window-only.
    - Overtime provenance and one live request per day.
    - `CustodyTransaction.payslipLineId`.
    - `payroll_run_frozen()`: attendance, exceptions, reports, leave and overtime are frozen from the owner's approval.
  - `phase8_guards`: a salary row is refused only when it changes an approved payslip of that employee.
  - `phase8_hardening` (from the reviews):
    - payment details snapshotted on the payslip;
    - payslips and lines frozen from approval, except a dispute's amount and totals;
    - the window and lock times set only on their own transition;
    - compute fields change only with a recompute;
    - ADJUSTED only during the window;
    - adjustments consumed only by a later month.
- **Pure core**:
  - `money.ts`: `dayRate`, `hourlyRate`, `overtimeRate`, `lineAmount`, `prorateLine`, `payslipTotals`.
  - `payroll/policy.ts`: 7 typed rules with tier validation.
  - `payroll/compute.ts`: `computePayslip` and a versioned `hashInputs`. No DB, no clock.
- **Services**:
  - Runs (create, compute on the latest policy keeping manual lines), manual and custody lines, comments.
  - Review chain accountant → manager → owner, with stale-input checks and send back.
  - The owner's approval opens a 48 h dispute window; disputes are adjusted, carried or rejected.
  - Lock: custody RETURN capped by the held balance, any shortfall carried; adjustments consumed exactly once. Then paid.
  - Policy versions; reminders.
  - Overtime: recorded by staff, capped at measured minutes, never from an auto-closed day; four-eyes decision.
  - Employees: the account link (owner for office roles); no self-edits; the owner is told of new files, salary and bank changes.
- **Reads / outputs**:
  - Staff run and payslip views (exception-first). The employee's own payslips from the window on, without comments.
  - Payslip PDF; xlsx bank, cash and accounting exports read from the snapshot.
- **UI**:
  - `/payroll` (runs, run page with steps, payslip with evidence, comments, disputes, exports), `/payroll/overtime`, `/payroll/policy` (owner editor, version history).
  - `/hr/employees` (list, new, profile with account link and salary history).
  - Field: المزيد → قسيمة المرتب, with disputes through the outbox (queued chip, refused disputes shown).
- **Worker**: `payroll.lock-window` every 15 min, `payroll.reminders` at 09:00.
- **Seed** `prisma/seed-payroll.ts`:
  - policy v1 and salaries (a raise mid-October, a bank transfer, a new hire without an account);
  - October evidence (lates, an absence, a missed check, a missing report, approved overtime);
  - the computed October run with a bonus and a custody deduction.
- **Tests**:
  - unit 798, including compute 16: every rule, boundaries, free lates, overlapping leave, absence on a leave day, proration and raises, an allowance-only change, DST months, determinism, single-rounding overtime, anomalies, policy validation;
  - integration 156, including payroll 5: determinism, stale inputs, review chain, 48 h freeze, disputes, lock and custody, locked-run refusals, carried difference consumed once, custody shortfall, overtime with four eyes;
  - e2e 3: the review chain with send back, evidence and exports, a dispute at 390 px answered by the accountant.
- **Reviews**:
  - schema-guardian: 1 blocker fixed (a custody line adjusted to 0 made the run impossible to lock). Also fixed: adjustments paid twice, payslip and line freeze from approval, the window/lock/compute fields on the run, the shortfall at lock, the bank snapshot, ADJUSTED after lock, adjustment month order.
  - ledger-money-reviewer: the same blocker fixed. Also fixed: the custody cap at lock, a second dispute on a corrected line, the adjustment once-only check, forgotten check-outs as overtime, double deductions (overlapping leave; absence on leave), split months over the salary, the custody lock order, single-rounding overtime, canonical order and the compute version in the hash, leavers owed an adjustment.
  - authz-auditor: 2 blockers fixed (the bank sheet read live bank details after approval; the "not your own" guards depended on an account link nothing set). Also fixed: editing one's own file, the subject reading and resolving reviewer comments, custody lines adjusted in a dispute, the dispute role checked first, the overtime replay and the check-out requirement, repo-only reads.
  - rtl-ui-reviewer: no blockers. Fixed: the queued/refused dispute state, the validation copy, the isolated date and time, the accessible steps bar with the current step, the empty run, the money comparison, button wording, the frozen note, the "أكد مكانك" wording for pings, formal PDF wording, the rate label, the incentive digits, the reply dialog wording.
- **Follow-ups**:
  - Leave balances and a leave request flow; overtime self-requests from the field.
  - Owner approval for large dispute adjustments (today the owner is only notified).
  - Holidays and schedules are not frozen by payroll yet (Phase 9).
  - Two day bases (calendar days for proration, 30 for deductions) — owner to confirm.
  - Stored line labels are Arabic (English users see Arabic).
  - The e2e review chain skips once the seeded October run is approved (re-run on a fresh seed).

## Phase 7 — Custody, client finance, portal lock, client portal, chats (done 2026-11-29)

- **Schema**:
  - `phase7_finance_portal_chat`:
    - custody settlements with real FKs, and spend/settlement guards;
    - invoice void provenance and one live invoice per milestone;
    - payment idempotency, void and receipt, plus the allocation cap per invoice;
    - lock suggestion states (one OPEN per rule/invoice) and lock release/override rules, with `NOTIFY portal_lock`;
    - message guard with `NOTIFY` on insert/update, `mentionUserIds`, conversations never deleted, member `lastSeenAt`, conversation backfill.
  - `estimate_line_client_note`: the "ملاحظات" column from the company's files.
  - `phase7_guards` (from the reviews):
    - a lock is inserted active on an open invoice of its own project;
    - closed suggestions are final;
    - a VOID invoice is unpaid;
    - the allocation cap checks its own isolation level.
- **Custody** `src/modules/custody`:
  - Engineer: spend (offline; the receipt photo goes first; "مفيش فاتورة" with a reason), cancel.
  - Accountant: bulk review (approval posts the project cost; never your own), advance/return (idempotent), correction (reversal; a row in a closed settlement gets a new opposite row instead), settle (no pending).
  - The accountant never moves, corrects or settles their own custody.
- **Finance** `src/modules/finance`:
  - Invoices: milestone and manual invoices, void.
  - Payments: idempotent (a replay returns the original result; another payload with the same id → 409); oldest due first; the rest kept as credit and allocated later; void.
  - Position = collected − costs.
  - Lock engine: suggestions only (negative position, more than 3 days overdue), nightly at 02:30, after payments and after custody approvals. Lock from a suggestion (invoice row locked first); unlock with a reason; hidden override ≤ 30 days; dismiss with a reason + 7-day snooze. Auto-release when the lock's invoice is PAID, skipped safely if it was already released by hand.
- **Portal** `/portal/[projectId]/…`:
  - Locked: only the invoice card (amount, due date, message, instructions, PDF, call) in the page; the header stays, so the client can still sign out. Every client data route answers 423, including the SSE heartbeat re-check.
  - Pages: home (weighted progress, next milestone/payment), gallery, chat, invoices and payments, estimate with change-order decisions.
  - DTO whitelists (money through `money.ts`).
- **Chat** `src/modules/chat`:
  - Membership rule (designers and others without a chat permission list nothing), idempotent send, mentions limited to people who may open the chat, read/seen.
  - Edit/delete within 15 min plus moderation; a deleted message keeps no text.
  - System cards with isolated amounts. SSE over one `LISTEN` per process, with a 15 s polling fallback.
  - Push to the site team, never to a locked client.
- **UI**:
  - Field: العهدة (queued spends shown "قيد الإرسال", cancel asks first) and المحادثات from المزيد (offline notice; Enter is a new line on phones).
  - Staff: `/custody` (exception-first) and the account sheet; `/finance` tabs الفواتير / الدفعات / المراكز المالية / قفل البوابة; project tabs المالية and الشات.
  - Client estimate PDFs follow the company's own layout.
- **Worker**: `finance.lock-suggestions` 02:30.
- **Seed** `prisma/seed-finance.ts`:
  - custody (an advance, approved spends with and without a receipt, a settlement, two pending spends, a second engineer);
  - villa milestone invoices (one paid, one overdue and partly paid → open suggestion);
  - the Zagazig flat locked from its overdue suggestion;
  - chat messages and cards.
- **Tests**:
  - unit 740: money helpers, portal DTO whitelist, token check for palette steps;
  - integration 151: finance 6, custody/chat 4, gallery fixed for the release reason;
  - e2e 5: custody spend at 390 px (reason, receipt photo with the fake camera, cancel), accountant approval, lock → client card and 423 → release, payment releases the lock, live client chat both ways.
- **Reviews** (all blockers fixed):
  - schema-guardian: no blockers. Fixed the lock/payment/void race, unlock vs payment, suggestion last-writer-wins, `clientNote` in the content hash, the settlement chain order, the milestone race error, VOID ⇒ unpaid, the cap's own isolation check, a deleted message's text, and the repriced copy plus edit revision for notes.
  - ledger-money-reviewer: 1 blocker fixed (correcting a settled row jammed the next settlement). Also fixed the lock row order, guarded auto-release, concurrent spend replay, idempotent cash, payment replay result, money without `Number`, positive amounts, audited cancel, rules re-run after custody approvals, per-project card amounts, a missing spend cost entry now throws, settle 404.
  - authz-auditor: 1 blocker fixed (the field chat list was open to designers). Also fixed: hidden photos leaving the client chat, accountant self-dealing on custody, mentions checked against access, no plan data in the client's change-order result, SSE re-check, stored PDFs never served by id, the permission check also for office roles.
  - rtl-ui-reviewer: 3 blockers fixed (silent offline chat, Arabic-Indic digits in copy, the lock overlay clipping and hiding sign-out). Also fixed: queued spends visible, confirm before cancel/delete, 44 px targets, Enter on phones, list markup, isolated amounts/%/dates, Cairo dates, mirrored back arrow, empty states, change-order buttons, responsive invoice lines, glossary wording (نوع المصروف، الإجمالي، المتبقي على العميل، الدفعات، المركز المالي بالسالب), contrast, the PDF gold text, the section share via `money.ts`. Undefined palette steps (`ink-50/600/800`) were replaced across the app.
- **Follow-ups**:
  - A receipt upload and an editable allocation preview in the payment dialog (Q5/Q6).
  - Position trend and dashboard cards (phase 9).
  - Client attachments in chat; an outbox for field chat messages; editing a pending spend.
  - FKs for `PortalLock.lockedById/releasedById/overrideById` and `LockSuggestion.closedById`.
  - Preflight blocks (or `NOT VALID` + `VALIDATE`) for CHECKs added on populated tables, before the first production deploy.
  - A nightly custody balance reconciliation (the balance is a projection checked only at settlement).
  - Run `prisma migrate diff` against a shadow DB (needs `shadowDatabaseUrl`).
  - The e2e "payment releases the lock" test skips once the seeded lock is used (re-run on a fresh seed).

## Phase 6 — Tasks, daily reports, media (done 2026-11-29)

- **Schema**: `phase6_tasks_reports_media` (Task template/client visibility/self-added/startedAt + FKs, partial unique per template/assignee/day, state CHECKs, freeze trigger; TaskTemplate per project with recurrence CHECK; DailyReport author/reviewer FKs, flags, late, client note, state machine + review provenance CHECKs, payroll lock; ContractorWorkLog task-unique + line FK, insert-only; MediaAsset publication + purgedAt, client-approved CHECK, freeze + same-project links; MediaPublication) and `phase6_guards` (schema review: nothing joins a reviewed report, report row shared FOR SHARE by task changes, report session must match, work logs must match an accepted done task, template site fixed, phase 5 evidence links frozen, publication changes only by re-publishing, FK indexes).
- **Tasks** `src/modules/tasks`: assign/bulk/edit/cancel (owner, manager), field start/complete/block/reopen (photos as earlier outbox items, idempotent by clientMutationId, "start" never undoes a completion), self-added tasks, recurring templates (00:30 + on first read). Late tasks join the day's open report; a reviewed day takes nothing new.
- **Reports** `src/modules/reports`: submit/edit before review (late within 2 days, first mutation id kept), flags (Q7) recomputed on every task change and under the review lock, review (reviewer ≠ author, reject needs a comment, MISSING only with an excuse, work logs for every DONE contractor task), bulk accept (clean only), MISSING at 02:00 (3-day catch-up, locked payroll days skipped, one failing day never stops the job), payroll reader, check-out hook (`REPORT_REQUIRED`).
- **Media** `src/modules/media`: gallery publish/unpublish/hide/suggest with a chat card, lazy watermarked client copy, streamed ZIP (≤ 200), selfie retention (410 after purge), portal lock 423 on media/ZIP/gallery/feed; field roles read site photos only (no receipts, signatures, hidden).
- **Field PWA**: التاسكات (locked until check-in, queued-change chip, reviewed day frozen), تقرير اليوم (tasks, issued materials, "مالحقتش"), صور الموقع (shoot-and-queue); the today card puts "اكتب تقرير النهارده" first while the report is due; the outbox now carries photos (multipart) and a flush called during a running pass gets its own pass; the camera shutter enables only once frames arrive.
- **Staff UI**: `/tasks` planner (blocked first), project tabs التاسكات (with recurring tasks) / التقارير / الصور (selection mode), `/reports` (needs-review first, select clean ones to accept), `/reports/[id]`, `/reports/month`. **Portal**: pill nav live for المتابعة and الصور; `/portal/gallery` with "النهارده حصل إيه".
- **Worker**: `reports.mark-missing` 02:00, `tasks.generate-recurring` 00:30, `media.selfie-retention` 03:45.
- **Seed** `prisma/seed-tasks.ts`: villa template, tasks over past attendance days (contractor + estimate line + 40 m²), reports accepted/rejected/incomplete/missing, photos, four published.
- **Tests**: unit rules 7; integration tasks/reports 11 + gallery 9 (full integration suite 141 green); e2e 4 (field tasks → photo → report → check-out at 390 px, 30 photos queued without signal arrive once, nightly review, gallery publish → client sees only approved photos). Also fixed: CRM pipeline e2e creates its own lead.
- **Reviews**: schema-guardian (2 blockers fixed in `phase6_guards`: links to reviewed reports, unlocked status read; plus evidence links, publication history, work-log and session matching, template site, indexes), ledger-money-reviewer (2 blockers fixed: review vs. task-change race — tasks locked under the report key, late tasks join the open report; plus late-report idempotency, fresh flags at bulk accept, op idempotency by mutation id, day-rate work logs, resilient MISSING job), authz-auditor (1 blocker fixed: the client feed shows only client wording; plus field roles never read receipts/hidden photos, storekeepers see their own tasks, per-project lock in the portal gallery, staff-only gallery reads, no-store for client media, lock payload), rtl-ui-reviewer (2 blockers fixed: "واتساب" wording, wrong back label; plus 48 px remove buttons, larger outdoor text, report-first check-out card, month report columns, real disabled ZIP button, 44 px pills/checkbox targets, queued chip, offline note, rejected-report next step, Latin camera stamp, single h1).
- Follow-ups: chunked/resumable byte uploads and worker-built large ZIPs (Q14/Q15); `X-Accel-Redirect` for media in production (the route reads the file today); a route for "رشّحها للعميل" (service only); camera preview crop vs. saved frame; revoke preview blob URLs; raw Prisma reads in three pages to move into repos; the e2e review/field specs skip on a dev DB whose day is already reviewed (re-run on a fresh seed).

## Phase 5 — Field PWA + attendance (done 2026-11-29)

- **Schema**: `phase5_attendance` (devices, challenges, sessions, geofence checks with evidence, pings, exceptions with `dedupeKey`, AttendanceDay, leave records, holidays, morning status, fingerprint imports/rows, push subscriptions, media perceptual hash), `phase5_attendance_guards` (payroll-lock trigger on days/exceptions/leave inside LOCKED/PAID runs, ping decided only by its own passing check, check-out group CHECK, session/check guards, challenge FK Restrict, `closedBy`), `phase5_ping_cancel` (SENT → CANCELLED, send-window CHECK).
- **Attendance** `src/modules/attendance`: nonce challenge, check-in/out and ping answers through one pipeline (refusals committed with evidence), anti-spoofing flags (jitter, speed, new device, duplicate photo), exceptions queue with decisions (leave/mission/violation/dismiss), manager close, device registration, morning status, push subscriptions, ping planning/sending/expiry, auto-close and day finalisation, morning reminder + 07:35 board, fingerprint preview/import.
- **Field PWA**: service worker (esbuild + Serwist runtime, `scripts/build-sw.mjs` → `public/sw.js`, production only), web push, Dexie outbox (`src/field/outbox`) with the "قيد الإرسال" sheet, camera capture (getUserMedia only, stamped), onboarding (location → camera → home screen → notifications → test ping), offline page.
- **Field API** `/api/v1/field/attendance/{challenge,check-in,check-out,today,pings/:id/respond}`, `/devices`, `/morning-status`, `/media`, `/push/{key,subscribe,unsubscribe}`; `/api/media/:id` (scoped), `/api/attendance/fingerprint`.
- **UI**: field اليوم (attendance card, sites nearest first), check-in/out flow, ping screen, morning form, onboarding; staff الحضور (today board, exceptions with evidence map and photos, month sheet, fingerprint import). Nav: attendance live.
- **Worker**: `attendance.pings.sweep` (every minute), auto-close, morning reminder/board, challenge purge.
- **Seed** `prisma/seed-attendance.ts`: devices, four villa days with checks, photos and pings (a missed ping, a jitter flag), morning status, an office fingerprint export imported.
- **Tests**: unit rules 14; integration 16 (see `docs/demos/phase-5.md`); e2e 4 (staff board/exceptions/sheet + engineer refused; 390 px check-in outside → inside → check-out with a fake camera and mocked GPS; nonce reuse).
- **Reviews**: schema-guardian (fixed: payroll lock on OLD and NEW rows, leave lock, ping deciding-check validation, check-out group, session/check guards, FK Restrict), authz-auditor (2 blockers fixed: media route scope, ping ownership; plus device, push host allowlist, morning-status membership, OWN_EXCEPTION only for the owner), rtl-ui-reviewer (blockers fixed: validation before queuing offline, shared API client, outbox labels and errors, today card loads with retry, 48 px targets, camera height/retry, translated resolutions, morning photo warnings), ledger-money-reviewer, two rounds (7 blockers fixed: punches sorted before problems, duplicate punches by identity, date + clock columns, punch problems over all stored punches with auto-clear, next-day check-out closes on its own day + day finalisation, pings cancelled on close + claim/skip on send, expiry grace + refusals committed instead of rolled back; plus decision lock order, default weekend, employment window, travel between different sites, office punches with sessions, manager close clamp, detail refresh, leave records only for absences, locked-period imports, date sanity, cross-export duplicate merge, employee-day lock first in attempts, office absences for people not in the file, nightly catch-up). Accepted risk: `sendPing` pushes inside its transaction, so a failed commit after delivery can resend once.
- Follow-ups: media is not yet behind the portal lock (phase 7); chunked uploads, the background perceptual-hash job and selfie retention (phase 6); `clientMutationId` for transfer confirm/reject and contractor payments; `window.confirm` dialogs; the map tile provider (OSM public tiles) to confirm for production; a column-mapping wizard for unusual fingerprint exports (known column names only today); passkey and IP rules (phase 9); VAPID keys must be set in `.env` for real push (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`).

## Phase 4 — Projects + inventory (done 2026-11-29)

- **Schema**: `phase4_projects_inventory` (nullable geofence until ACTIVE + radius 20–1000 + one project per accepted version; StockPlan unit cost + insert-only StockPlanRevision; per-type StockBalance totals with the on-hand identity CHECK; movement field/cost CHECKs, lifecycle trigger (pending → posted/rejected only, nothing deleted), REVERSAL inserted POSTED and never of TRANSFER_IN/REVERSAL; variance/purchase-request decision provenance and freeze; change-order provenance, transitions and freeze; contractor basis CHECKs; voidable contractor payments; insert-only ProjectCostEntry), `phase4_ledger_guards` (cancelling cost entries via `reversesEntryId` + partial unique source; plan quantities only via revisions (AFTER INSERT trigger); TRANSFER_IN created pending; variance ⇔ movement status sync (deferred); change-order transitions + total formula CHECK) and `phase4_stock_value` (moving-average `StockBalance.value`).
- **Inventory** `src/modules/inventory`: pure ledger, `postMovement` (receipt/issue/worker return/return to supplier/write-off/adjust; over plan → PENDING_APPROVAL + variance + approval), reversal, transfers (OUT posts, IN waits for the destination; refusal reverses the OUT), purchase requests (+ approvals), plan check, moving-average stock value and project cost entries; approval handlers STOCK_VARIANCE + PURCHASE_REQUEST.
- **Projects** `src/modules/projects`: create from an accepted version (plan + milestones) or manual (+ link later), geofence/details, status lifecycle with client stages, team, change orders (catalog / estimate-line / free lines, submit, staff-recorded decision → plan deltas), contractors (assignments, payments → labour cost, void).
- **Field API** `/api/v1/field/stock/{movements,plan-check,transfers/:id/confirm|reject}`, `/purchase-requests`, `/projects/:id/{store,materials}`, `/parties` (online-only, idempotent by `clientMutationId`).
- **UI**: `/projects` (+ new project dialog), `/projects/[id]` workspace (overview with Leaflet geofence editor + "use my location", status actions, milestones, costs; المقايسة والتعديلات = change orders list/editor; المخزن with exception-first filters, striped plan bars, history + reverse, transfers, incoming confirmations, material requests; الفريق; المقاولين), `/inventory` overview, field `/field/store` (big buttons, plan list, incoming transfers, requests). Nav: projects + stores live.
- **Seed** `prisma/seed-projects.ts`: the villa gets its accepted estimate linked (30 plan rows, 4 milestones), receipts, issue + worker return, a pending over-plan receipt, an approved and a draft change order, a contractor with a payment, a pending transfer to the Zagazig flat; PROJECT sequence bumped.
- **Tests**: unit ledger (property test: balance = Σ signed posted, never < 0; plan maths; change-order totals); integration 23 (create from estimate + once-only, activation rules + client stage, within/over plan + approve/reject, material outside the plan, two concurrent receipts → one posts, concurrent issues never negative, idempotency, reversal + frozen rows, transfer pair + refusal + DB refuses posted TRANSFER_IN, confirm vs reject race, change order → plan (clamped), purchase requests, contractor payment void, authz, handed over/closed, moving-average transfer cost, stranded-transfer guard, destination-only confirm, variance that grew, PR replay race, no costs for engineers, DB invariants: balances/totals/plans = movements/revisions); e2e 5 (villa workspace, manual project → geofence → engineer → start, change order → client approval, manager over-plan receipt → inbox approval, engineer over-plan receipt at 390 px).
- **Reviews**: schema-guardian (blocker fixed: void cost entry vs unique source → `reversesEntryId`; plus posted TRANSFER_IN, change-order skipping the client, silent plan changes, pending request mutability, variance sync, client-supplied cost, blank void reason — all in `phase4_ledger_guards`), ledger-money-reviewer (2 blockers fixed: moving-average stock value instead of an all-time average; closing a source with a transfer still waiting elsewhere; plus lock orders for plan link and purchase-request cancel, PR idempotency race, client-supplied change-order BOM, plan-row insert race, variance that grew, RETURNED refused, device-time window, paid once per contractor), authz-auditor (no blockers; fixed: transfer confirm/reject authorize before locking (no id probing), project/order/line pairs checked, field store page guard, zod in removeMember, doc table rows), rtl-ui-reviewer (6 blockers fixed: exception-first store view and inventory order/links, labelled material select, visible radio focus, locale-aware errors, supervision %, 48 px field targets; plus bidi coordinates/numbers, low-stock text cue, plan-bar labels, dedicated dialog descriptions, per-row action labels, confirmations, field button weight).
- Follow-ups: transfer confirm/reject, `createTransfer` and contractor payments have no `clientMutationId` yet (phase 5 outbox); reversing an approved over-plan receipt leaves the plan raised (plan history is kept; adjust with a change order); notifications to engineers link to `/projects/...` which they cannot open (field project view in phase 5); STOREKEEPER opening `/inventory` → store links bounce to `/field`; `window.confirm` for change-order delete/cancel and team removal (shared confirm dialog later); project/site wording (المشروع vs الموقع) to settle with the owner; supplier bills (phase 7), receipt photos/signatures (phase 6).

## Phase 3 — CRM + quotations (done 2026-11-29)

- **Schema**: `phase3_crm_quotations` (ClientStageChange, VisitStatus/LostReason enums, owner and visit-engineer FKs, LOST ⇔ reason, Service code/order, quotation edit revision + content hash + bill-to snapshot + decision columns + replacement link, invoice discount, money/status CHECKs, quotation freeze trigger + line guard; also the estimate send snapshot with a backfill) and `phase3_quotation_checks` (decision/send/replacement columns only with their status; service links Restrict).
- **CRM** `src/modules/crm`: clients (`CL-<year>-NNNN`, duplicate-phone warning), pure stage rules, `advanceStageInTx` used by visits/quotations/estimates (forward only, never out of LOST), manual moves with LOST reasons and stale-drag 409, timeline, next actions, visits (free/paid, engineer notification), pipeline stats per Cairo month, overdue follow-ups.
- **Quotations** `src/modules/quotations`: services price list, quotations (`QUO-<year>-NNNN`; discount + totals in one update; send freezes with hash + bill-to; accept → draft invoice; duplicate replaces the sent one; nightly expiry), quotation PDF.
- **Invoices (basic)** `src/modules/finance`: draft from quotation, issue by `finance.manage` with `INV-<year>-NNNN` + bill-to in one update (quotation → INVOICED), invoice PDF. Payments/allocations/void/portal lock come in phase 7.
- **PDF route** now serves estimate | quotation | invoice with a permission per kind.
- **UI**: `/clients` (board with drag-and-drop + "انقل إلى" menu, table, filters, overdue toggle, LOST dialog), `/clients/[id]` (timeline, visits, quotations, estimates, invoices; next action, notes, visits, new quotation/estimate), `/visits`, `/quotations` + editor, `/settings` hub + `/settings/services`, `/finance/invoices` + detail; dashboard cards (approvals waiting, overdue follow-ups, clients per stage + conversion).
- **Seed** `prisma/seed-crm.ts`: 5 services, 7 clients across the stages with visits, quotations, a draft and an issued invoice.
- **Tests**: unit stage rules; integration 10 (stage hooks, LOST/stale rules, freeze 423, accept → invoice → issue by accountant only, replacement, gapless numbers, expiry, stats, engineer must be staff, one quotation per paid visit under parallel clicks, authz); e2e 3 (lead → paid visit → quotation PDF < 3 min; LOST via menu; accepted quotation → accountant issues the invoice).
- **Reviews**: schema-guardian (no blockers; CHECK follow-ups applied), authz-auditor (blocker fixed: visit engineers/owners must be staff; also line ↔ quotation checks, self-replacement, expired-quotation acceptance, cancelled visits, variant only for estimates), ledger-money-reviewer (blocker fixed: paid-visit quotation race; also stored due date kept on issue, issue date this year and not in the future, quotation invoice cannot be deleted, narrow catch), rtl-ui-reviewer (5 blockers fixed: overdue toggle, double-click guard, Cairo wall-clock for visit/follow-up times, add-line form kept on failure, inputs re-keyed by server value; menu only offers allowed moves).
- Follow-ups: `duplicatedFromId` instead of a client-supplied `replacesId`; audit rows for quotation line/discount edits; a DB link INVOICED ⇔ issued invoice (before phase 7 voids); visit photos wait for the media pipeline (phase 6); engineers cannot open `/clients/[id]` from the visit notification yet (field visits view in phase 5).

## Phase 2 — Estimates + PDF (done 2026-11-29)

- **Schema**: `phase2_estimates` (decision provenance, `editRevision`, FKs to price-history rows, one open version per estimate, pre-send freeze of IN_REVIEW/APPROVED_INTERNAL, money/reason CHECKs) and `phase2_estimates_checks` (send/decision columns only with their status); the send snapshot (title, area, region, bill-to) lands in `phase3_crm_quotations` with a backfill.
- **Approvals engine** `src/modules/approvals` (request / decide / cancel, ordered role steps, OWNER may decide any step, comments required for reject/return, notifications) + `/approvals` inbox.
- **Estimates** `src/modules/estimates`: create blank / from template / copy, sections (manual or from catalog categories), catalog lines priced inside the transaction with BOM snapshots, free-text lines, contractor per line, client-supplied materials, overrides with reasons, bundles, paste-a-column quantities, payment terms (Σ 100 %), drift banner + refresh, submit → approve → send (one update with hash + validity + document snapshot; older versions superseded), new version, staff-recorded client decision (ACCEPTED final; open draft sibling discarded), templates, nightly expiry job. `editRevision` → 409 on stale editors.
- **PDF**: `src/pdf` (layout with embedded Alexandria + IBM Plex Sans Arabic, "صفحة ١ من ٣" counters, draft watermark), 4 estimate templates, Playwright render in the worker (`pdf.render`), `/api/pdf/estimate/:id?variant=` (permission per variant, 202 + enqueue while rendering). Fonts vendored in `public/fonts` (OFL).
- **UI**: `/estimates` list + new dialog, `/estimates/[id]/v/[n]` keyboard editor (Enter/arrows, add-row with item search, paste column, Ctrl+D, override/discount/terms/decision/template/send dialogs, sticky totals + internal margin), `/estimates/templates`.
- **Seed** (`prisma/seed-estimates.ts`, through the real services; seed runs with `tsx --conditions=react-server`): template "شقة ١٥٠ م² تشطيب كامل", accepted villa estimate, Zagazig v1 sent + v2 draft, one in review.
- **Tests**: unit (golden totals, fast-check properties, hash stability), integration 10 (pricing snapshot, persisted totals = calculator, 409/422, review → approve → send freeze incl. price changes and later client/title edits, raw SQL attacks 423, drift + refresh, supersede, accepted final + roll-up, missing prices / terms, templates, concurrent send, expiry, accountant DTO), pdf 5 (4 variants via Chromium, no internal strings in client PDFs), e2e 2 (template → keyboard line → override → review → approve → send → PDF route → acceptance; accountant view).
- **Reviews**: schema-guardian ×2 (2 blockers fixed in `phase2_estimates_checks`), ledger-money-reviewer (3 blockers fixed: lock order in `updateHeader`, PDF unit prices at column scale via `formatRate`, document snapshot frozen at send; plus qty > 0, partial refresh keeps the price date, open sibling on acceptance, expiry RETURNING, custom-line edits refused), authz-auditor (2 blockers fixed: accountant no longer gets computed/override prices or reasons, drift needs `estimate.edit`; PDF id format tightened), rtl-ui-reviewer (3 blockers fixed: double commit on Enter+blur, navigation stays inside a section, PDF tab opened inside the click; plus Arabic digits in dialogs, icon flips, copy).
- Follow-ups: self-approval is allowed (a manager may approve their own estimate) — owner to confirm; `window.confirm` dialogs → shared confirm dialog; draft PDFs are not cleaned up; custom lines count as labour in the split and as cost 0 in the margin.

## Phase 1 — Catalog (done 2026-11-29)

- **Schema**: `phase1_catalog` (ContractorRegion, `searchKey` + pg_trgm GIN on items/materials/contractors/suppliers, `isActive` on units/categories, real FKs for purchase unit and conversion units, CHECKs on prices/waste/qty/factor/rating/bundles, insert-only triggers on `MaterialPrice` and `LaborRate`) and `phase1_catalog_restrict` (Restrict on optional price links and the category tree).
- **Module** `src/modules/catalog`: pure pricing (`pricing.ts`: region/supplier/date tiers, contractor overrides, waste defaults, missing-price flags, FIXED mode, fingerprint), batched resolver (`resolve.ts`, used by estimates inside their transactions), services with audit for units, regions, suppliers, contractors (+ regions), categories (2 levels), materials (+ conversions, price per purchase unit → base unit), prices, bulk "+%" for materials and labour (advisory lock + idempotent per submit), items + BOM (revision bump), labour rates, archive. Arabic search normalisation (`src/lib/arabic.ts`).
- **Excel import** (`/catalog/import`, `POST /api/catalog/import`): materials + prices, items + labour, BOM; auto column mapping (Arabic/English headers), dry run with row-level errors, commit in one locked transaction, percent cells, Arabic digits, real calendar dates, idempotent prices, empty cells never wipe data.
- **Screens** (`/catalog/*`): items (category tree, search, supplier/mode/region filters, missing-price filter, cost columns, drawer with details/BOM/labour/cost preview by region + contractor), materials (price per region, sparkline, history, new price, bulk update), labour matrix, contractors, suppliers, categories, units, regions, import wizard. Shared UI: Sheet, Tabs, Checkbox/Switch, async Combobox (popover layer), Table, SubNav, URL filters + pager, Sparkline, `useActionRunner`, `titleFrom` (page titles from messages).
- **Seed** `prisma/seed-catalog.ts`: 40 materials, 31 items in 11 sections, 5 suppliers, 4 contractors with overrides, a bundle (tiling → skirting), a cement price history.
- **Tests**: unit 23 (calculator, parsing), integration 17 (price change updates every item, insert-only history 423, region/contractor resolution, bulk rounding + idempotency, missing filter, revision bump, Arabic search, category depth, authz, import 500 items < 10 s, row errors, idempotent re-import, percent cells, concurrent commits, BOM), e2e 3 (costs, missing filter, BOM drawer, regional preview, new material → price → bulk +10%, accountant read-only, engineer blocked).
- **Reviews**: schema-guardian (no blockers; Restrict follow-ups applied), ledger-money-reviewer (4 blockers fixed: percent cells, import idempotency per effective date, bulk compounding, import planning outside the transaction; plus `zSignedPct` 500, `fromSpreadsheetNumber` exponent form, date roll-over, factor > 0, effectiveTo copy, `.eq` comparisons), authz-auditor (no blockers; fixed: body-size check before buffering, xlsx magic bytes, mapping JSON 422, P2003 → 422 `INVALID_REFERENCE`, archived references refused, labour on FIXED refused, import never wipes fields, BOM all-or-nothing, archive audit before/after), rtl-ui-reviewer (3 blockers fixed: combobox list in a popover layer, combobox keyboard/ARIA, page titles from messages; plus sheet slide + describedby, pager bidi, cost grid at 390 px).
- Dev note: `devIndicators: false` in `next.config.ts` (the dev badge covered RTL sheet buttons).

## Done

### Planning package

Requirements, architecture, roadmap, module specs, screens, design system, Prisma schema, `.claude/` agents/skills/hooks, scaffold, core libs (`money`, `geo`, `time`), brand assets.

### Environment (2026-11-28)

- Dependencies upgraded to the latest stable versions compatible with Next 16 / React 19 / Prisma 7 / Tailwind v4; pnpm 10.34.9 pinned. Held-back versions and API changes: `docs/01-architecture.md` → "Pinned versions and API notes".
- No Docker on the dev machine: `scripts/dev-db.sh` (`pnpm db:local init|start|stop`) runs a project-local PostgreSQL 17 cluster from the installed binaries on **port 5433** (data in `.data/pg`). The dev compose file also maps 5433 now.

### Phase 0 deliverables

- **Database**: 4 migrations — `init` (+ full raw-SQL catalogue), `phase0_schema_hardening` (payroll lock guards, Restrict on frozen-document paths, BOM snapshot columns, every FK indexed, CHECKs, invoice/payslip snapshots), `phase0_schema_guards` and `phase0_ledger_integrity` (see "Schema review" below). Ledger rules future services must respect are in `.claude/skills/money-math/SKILL.md` → "Lock order". `prisma/sql/constraints.sql` mirrors all raw SQL. Trigger errors (`immutable: …`) map to HTTP 423.
- **Auth** (Better Auth 1.7): username **or** Egyptian mobile + password; no sign-up; only `/sign-in/username`, `/sign-out`, `/get-session` exposed; ban check; login audit + `lastLoginAt`; 30-day sliding sessions for field/clients, 12 h absolute for office roles; cookie cache off (revocation is immediate).
- **Permissions v2** (`src/lib/auth/permissions.ts`): 55 actions as a table-driven matrix (`permissions.expected.ts`), project-bound actions denied without a resource, own-resource rules, clients must own the project (membership alone is not enough), `canManageAccount` escalation rules, `settingActionFor`.
- **Routing**: `src/proxy.ts` (Next 16) sends anonymous users to `/login?next=`; `requireShell` / `requirePermission` / `requireCtx` / `requireFieldCtx` / `requirePortalCtx` are the authoritative checks. `safeNext` blocks open redirects (incl. dot-segment tricks).
- **Shells (Arabic RTL + English toggle)**: staff (sidebar on the start side, collapsible, mobile sheet below `md`), field PWA (bottom nav, 48 px targets, online/offline chip), portal (pill nav, locked-screen component for phase 7). Error/loading boundaries per group, `not-found`.
- **Users module**: create staff/client accounts with a one-time password (shown once), change role (revokes sessions), temporary password, sign out everywhere, deactivate/activate, own password change (forced after a temporary password), locale. All writes in one transaction with `AuditLog`.
- **Audit log** page, **dashboard** placeholder (live counts), **field today** (my sites), **portal home** (my projects, whitelisted DTO), field API `GET /api/v1/field/projects/:id/store` (scoped).
- **Worker**: esbuild bundle (`pnpm worker:build` → `dist/worker/index.mjs`), pg-boss 12 registry, Cairo cron, `system.heartbeat` every minute; `/api/health` reports DB + worker heartbeat age. `enqueue(name, data, { tx })` uses pg-boss `fromPrisma` (job exists only if the transaction commits).
- **Seed** (idempotent): units, regions, settings, schedules, holidays, a user for every role, 2 clients, 2 sites (فيلا الشروق، شقة الزقازيق) with stores and members. Login table: `docs/demos/phase-0.md`.
- **CI**: `.github/workflows/ci.yml` (typecheck · lint · unit · worker build → integration with Testcontainers → e2e with Postgres service). **Docker**: `web`, `worker`, `migrate` targets; prod compose updated.
- **Docs**: `docs/demos/phase-0.md`, `docs/plans/phase-0.md`, requirements §5 decisions, 03-screens fixes, authz / prisma-migration / deploy skills updated.

### Tests (all green on 2026-11-29)

- `pnpm typecheck` ✓ · `pnpm lint` ✓
- `pnpm test` — 532 unit tests (zod money helpers incl. Arabic digits and DB-size caps, audit redaction of Decimals/secrets, permission matrix role×action, scope rules, routing + open-redirect property test, session policy, phone normalisation, error mapping, storage traversal, i18n parity/glossary, shell RTL snapshots, portal DTO safety, worker registry, money formatting).
- `pnpm test:int` — 43 integration tests on real Postgres (sign-in by username/phone, allowlist 404s, ban, 12 h staff cap, role change revokes sessions + audit, escalation rules, last-owner race, client scope, field store 403/200/401, audit rollback).
- `pnpm build` ✓ (production build on Windows, all routes dynamic).
- `pnpm test:e2e` — 11 Playwright tests (ar-EG, 1440 + 390): RTL shells, English toggle, role routing, phone login, other-site store 403, temporary password → forced change, role change logs the user out, open-redirect safety, no horizontal scroll at 390.

### Reviews run

- `schema-guardian` ×3 (+ a blocker-only pass on migration 4) → blockers fixed in migrations 2–4.
- `ledger-money-reviewer` → `zPct` threw on bad input, audit stored Decimal internals, secret redaction missed `newPassword`-style keys, `MoneyText` red zero, zod helpers accepted negatives/oversized values (all fixed with tests); transfer-pair double counting, unpaired TRANSFER_IN, payroll DRAFT → LOCKED, override/discount reasons, custody correction design (fixed in migration 4); lock order documented.
- `authz-auditor` → open redirect (blocker) fixed; last-owner race, client-must-own-project scope, coarse admin gate, nginx `X-Forwarded-For`, cookie cache off, portal ctx helper — fixed.
- `rtl-ui-reviewer` → portal overflow at 390 px (blocker) fixed; mobile staff nav, contrast (warning-700 token), inline dialog errors, one-time-password dialog, error/loading boundaries, Egyptian copy — fixed.

### Schema review (migration 3 `20261128224538_phase0_schema_guards`, 2026-11-28) — partly superseded by migration 4 (ACCEPTED is final; custody PENDING rows are never deleted)

- Sent `EstimateVersion` header frozen: `sentAt` immutable, status forward only (SENT → ACCEPTED/REJECTED/SUPERSEDED/EXPIRED; ACCEPTED/REJECTED/EXPIRED → SUPERSEDED), acceptance/rejection columns set once with their status, only `pdfAssetIds` free; CHECK `sentAt` ⇒ post-send status. `contentHash` must be written in the same UPDATE that sets `sentAt`.
- Guards lock parents `FOR NO KEY UPDATE` (was `FOR SHARE`, which deadlocked "edit two lines, then update totals": reproduced 3/3 before, 0/4 after incl. concurrent payment allocations). Writers of one version/invoice/payroll run are serialised.
- Sections, payment terms, lines (version) and BOM components (line) cannot move between parents; section-mismatch error now starts with `immutable:`.
- Stock: POSTED and REJECTED movements frozen; REVERSAL must match a POSTED movement (store, material, qtyBase); TRANSFER_IN counterpart must be a POSTED TRANSFER_OUT (same material/qtyBase, other store); no self links.
- Finance: allocations only to ISSUED/PARTIALLY_PAID invoices and non-void payments; CHECKs status ⇔ `paidAmount`, VOID ⇒ `voidReason`; VOID freezes `voidReason`, `paidAmount` may only decrease. `ClientPayment` never deleted, only voided once (`voidedAt` + `voidReason` together). Custody: decided rows frozen except `settlementId` once; PENDING → APPROVED/REJECTED only; delete only while PENDING.
- Payroll: LOCKED → LOCKED may change `payoutDate`; runs cannot be inserted as LOCKED/PAID; `PayrollDispute` → `Payslip` is Restrict.
- Real FKs (Restrict + indexes): `Material.baseUnitId`, `CatalogItem.unitId`, `StockMovement.unitId/purchaseRequestId`, `PurchaseRequestLine.materialId/unitId`, `PortalLock.invoiceId`.
- Verified: 214/214 SQL attack + legit-flow cases (rolled back), from-zero replay + `migrate diff` empty, raw objects identical to dev DB, `test:int` 43/43, typecheck ✓.

### Schema review (migration 4 `20261128231720_phase0_ledger_integrity`, 2026-11-29)

- Allocations insert-only; same client on payment and invoice; Σ allocations ≤ payment amount (payment row locked; refuses to run outside READ COMMITTED).
- Invoice / EstimateVersion / PayrollRun inserted as DRAFT only; ClientPayment never inserted voided.
- Transfers: TRANSFER_IN ⇔ counterpart (two-way CHECK); a TRANSFER_OUT can be reversed only if no live TRANSFER_IN points at it, and an IN can be posted only if its OUT is not reversed (OUT locked first).
- Payroll: LOCKED/PAID need `lockedAt`, `inputsHash`, `computedAt`, `disputeWindowEndsAt` (lock after the window); PAID needs `payoutDate`; LOCKED only from DISPUTE_WINDOW, PAID only from LOCKED.
- Estimates: send needs `contentHash`; price override needs reason + who; discount > 0 needs a reason; ACCEPTED is final (changes go through change orders).
- Custody: corrections keep account/type/amount of an APPROVED original (balance negates corrections; SETTLE counts 0); PENDING rows are editable or CANCELLED, never deleted (keeps `clientMutationId` idempotency); default status PENDING; REJECTED needs `rejectReason`.
- FKs: `PortalLock.suggestionId`, `PortalLock.releasedByPaymentId`.
- Verified: 331/331 SQL cases (263 attacks, 68 legitimate flows), 5 two-session races refused under every isolation level, 0 deadlocks in the 4 parent-lock scenarios, replay from zero + empty `migrate diff`.

## Next

1. Owner confirms or changes the Phase 0–9 defaults (`docs/00-requirements.md` §5) and the open questions below.
2. Go-live preparation (`docs/runbook.md`):
   - a VPS and a domain; TLS;
   - `.env.production` from `.env.production.example`, including VAPID keys;
   - the offsite backup provider;
   - first deploy with `roles.sql` and the bootstrap;
   - a load check from a second machine;
   - a weekly verify that shows a good `BackupRun`.
3. ~~Watch the first CI run on GitHub~~ — green on 2026-12-20 (`afa8b93`).
4. Try the new screens on a real iPhone and a real Android phone.

## Open questions for the owner

- Confirm the Phase 0 defaults (STOREKEEPER sees all sites; DESIGNER uses the field app; usernames Latin-only; session lengths; who manages which accounts).
- **Client passwords are issued by staff**, so a manager/accountant could sign in as a client. Before phase 3 adds "client accepts estimate": deliver client passwords by SMS/WhatsApp, or require the client to change it and tag client decisions with the session?
- Original vector logo (SVG/AI) for crisp PDFs and icons.
- Domain name for production and the offsite backup storage provider (restic on S3-compatible storage: Backblaze / Wasabi / Contabo Object Storage).
- Which tables need an Excel export (phase 9 Q13).
- Weekend days and working hours for site vs office staff (seed uses Friday, 08–16 site, 09–17 office).
- Existing Excel price lists to import in Phase 1.

## Known gaps

- From the 2026-12-20 audit: confirming or rejecting a transfer takes no `clientMutationId` (a repeat is refused by the movement's status, not replayed).
- The local demo database (`trust`) holds leftovers of old e2e runs (cement receipts of 888,888 t and 999,999 t), so its dashboards show absurd figures; reseed it before a demo.

- **`.env` must be edited by the owner** (Claude is not allowed to edit it): set `DATABASE_URL` to port **5433**, add `TEST_DATABASE_URL`, and fill `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` (push is skipped without them) — see `.env.example`. Until then commands need `DATABASE_URL=… pnpm …`.
- The first push to GitHub is done; CI is green there since 2026-12-20. `.gitignore` keeps out `.env*` (except the two examples) and build output.
- Docker not installed locally: image builds and Testcontainers were not exercised on this machine (integration tests ran against the local cluster via `TEST_DATABASE_URL`).
- ESLint held at 9.39.x (past end of support) until eslint-config-next supports ESLint 10. `@types/web-push` 3.x does not match web-push 4's named exports (use named imports).
- Page `<title>`s are hard-coded Arabic (not yet from `messages/*.json`).
- Production runs the app as `trust_app` (`deploy/db/roles.sql`, DML only); the runbook's first-deploy steps must be followed or the guards can be disabled by the app.
- DB guards still service-enforced only (revisit with the ledger reviewer when each phase lands): `ProjectCostEntry` immutability (AuditLog is append-only by trigger since phase 9); negative `discountAmount` and empty-string reasons (phase 2); reversing a posted TRANSFER_IN; a rejected reversal/TRANSFER_IN uses up the movement's only slot (phase 4). Soft references without FK: `Material.purchaseUnitId`, `MaterialUnitConversion` units, `CustodyTransaction.settlementId` (no settlement model yet).
- A `ClientPayment` cannot get `receiptAssetId`/`providerRef` after it is created (Paymob, post go-live, must insert on the confirmed callback).
- `money.ts` still lacks helpers later phases need (base-unit conversion, day rate, invoice totals, milestone %, custody balance, allocation open amount) — add them in the phase that needs them; never round elsewhere.
- Services must lock in the documented order (payments before invoices, parent before children) — a reproduction of the deadlock otherwise is in the migration-3 review notes.
- Schema follow-ups from the final review (later phases): partial unique on `reversesMovementId WHERE status <> 'REJECTED'` (or insert reversals as POSTED only) — phase 4; a lint/test rule that services never set `isolationLevel` above READ COMMITTED (allocation and transfer guards refuse to run otherwise); `CustodyTransaction.settlementId` FK when the settlement model lands — phase 7; `CustodyTransaction.projectId` FK to Restrict; service test for payment void → re-record → re-allocate status transitions — phase 7.
