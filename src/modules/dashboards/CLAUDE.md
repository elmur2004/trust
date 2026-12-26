# dashboards: role boards

Spec: `docs/modules/11-dashboards-notifications-settings.md` (Dashboards). Defaults: `docs/plans/phase-9.md` (Q1–Q6).

The module only reads. Each block checks the permission of its own source (`can(ctx, …)`), never the role name.
**Rule: every number on a board equals the count of the list its link opens** (`__tests__/boards.int.test.ts`
compares them). Change a list's filter and its count here together.

- **Who sees which board:** `dashboard.owner` (owner), `dashboard.manager` (owner, manager), `dashboard.accounts`
  (owner, accountant). The manager never gets the company cash position or per-project positions.
- **`waiting.ts` → `waitingWork(ctx)`:** one row per kind of waiting work the user acts on (estimates, over-plan,
  purchase requests, daily reports, suggested photos, custody, change orders, new phones, attendance exceptions,
  overtime, visits not closed), with its link; rows at zero are left out. `/approvals` reuses it for "other screens".
- **`ownerBoard`** (`repo.ts`): six KPIs, hero position, `positionTrend` (finance), collected vs spent, estimates sent
  and accepted (`charts.estimatesByMonth`: one estimate once a month, newest version), `charts.stockBySite` (same
  "over" rule as `inventory/repo.storeRows`; values at the plan's unit cost, against the estimate plus change orders,
  without approved variances), `charts.pipelineCard` (crm `pipelineStats`), today's exceptions (listed under the KPI),
  risk, payroll and top variances to decide.
- **`managerBoard`:** `waitingWork` and today's sites with the four morning states (`components/morning-chip`).
- **`accountantBoard`:** position and trend; due this week and overdue (all of them, listed); money without an invoice
  (`creditsWithoutInvoice`); receipts without a supplier bill (`inventory/bills/repo.unbilledReceipts`); lock
  suggestions and locked portals; custody; contractor payments this month; the latest payroll run.
- **Designer's phone home:** `components/designer-home`, used by `src/app/(field)/field/page.tsx`.
- **Money:** SQL sums of numeric columns returned as text, then `money.ts`. Never JS floats (charts convert only to
  draw; every chart has a table with the exact amounts).
- **Time:** timestamps are bounded by `cairoTimeToUtc` and grouped `AT TIME ZONE 'Africa/Cairo'`.
- **UI:** `src/app/(staff)/dashboard/page.tsx`, `components/`, `src/components/trust/charts/`.
- **Performance:** `scripts/perf/dashboard-queries.ts` on the 30-project seed; run it after changing a query here.
