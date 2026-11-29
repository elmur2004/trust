# 02 — Roadmap (build order for Claude Code)

Each phase is shippable: it ends with a seed, green tests, an updated `docs/STATUS.md`, and a short demo script in `docs/demos/phase-N.md`. Do not start a phase before the previous one is green. Use `/build-phase N` to run a phase.

| # | Phase | Scope | Spec | Must test |
|---|---|---|---|---|
| 0 | Foundation | Repo setup, Docker Compose (dev), Prisma 7 + adapter, Better Auth, roles + `can()`, scoped repos, RTL shell (staff/field/portal), tokens + fonts, i18n, audit, StorageDriver, pg-boss worker, error mapping, CI | `01-auth-roles.md`, `01-architecture.md`, `design/DESIGN_SYSTEM.md` | Permission matrix (table-driven), scope leakage, RTL snapshot of shells |
| 1 | Catalog | Units, regions, materials + prices + conversions, suppliers, contractors, categories, items + BOM, labour rates, XLSX import, bulk price update | `02-catalog-pricing.md` | Price resolution (date, region, supplier, contractor), cost calculator, import |
| 2 | Estimates + PDF | Estimate editor (keyboard grid), sections, templates, bundles, versions, review/send, snapshot, payment schedule, 4 PDF templates | `03-estimates-boq.md` | Golden totals, Decimal property tests, immutability of sent versions, Arabic PDF visual snapshot |
| 3 | CRM + quotations | Clients, pipeline Kanban, visits, services price list, quotations + PDF, invoices from quotations (basic) | `04-quotations-crm.md` | Stage transitions, numbering |
| 4 | Projects + inventory | Project from estimate, geofence picker, members, stock plan, ledger, balances, variance approvals, change orders, purchase requests, contractors on site | `05-projects-inventory.md` | Concurrency, no negative stock, transfer pairs, balance == ledger (property test) |
| 5 | Field PWA + attendance | Serwist, install/onboarding, push, outbox, check-in/out with nonce + checks, pings, morning status, fingerprint import, AttendanceDay, exceptions queue | `06-attendance-geofence.md` | Geo maths, nonce replay, idempotent retries, Playwright mocked geolocation |
| 6 | Tasks, reports, media | Tasks, daily reports + review, media pipeline, gallery approval for client, watermark, zip | `07-tasks-daily-reports.md`, `10-chat-media.md` | Report state machine, client never sees unapproved assets |
| 7 | Custody, finance, portal, chat | Custody ledger, invoices, payments, allocations, cash position, lock suggestions + lock, client portal, chats (SSE) | `09-custody-finance-portal.md`, `10-chat-media.md` | Allocations, auto-unlock, all portal routes 423 when locked, DTO snapshots |
| 8 | Payroll | Employees + salary history, policy versions + editor, compute, run lifecycle, disputes, payslips | `08-payroll.md` | Rule fixtures, determinism, lock immutability, 48 h window |
| 9 | Dashboards + hardening | Owner/manager/accountant dashboards, approvals inbox polish, notifications prefs, production compose, backups + restore drill, load test (50 users / 30 sites), security pass | `11-dashboards-notifications-settings.md` | Restore from backup, p95 < 300 ms on dashboard queries with seed of 30 projects |

Phase 2 (after go-live): central warehouse, Paymob online payments, WhatsApp notifications, Expo native field app with mock-location detection, designer role and design project tracking, accounting export.

## Definition of done (every task)
- Types pass (`pnpm typecheck`), lint passes, tests for the acceptance criteria pass.
- Arabic UI copy present in `messages/ar.json` (and English), RTL checked.
- Permissions: action protected, repo scoped, DTO safe.
- Audit rows for sensitive writes.
- `docs/STATUS.md` updated.
