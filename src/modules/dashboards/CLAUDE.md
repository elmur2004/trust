# dashboards: role boards

Spec: `docs/modules/11-dashboards-notifications-settings.md` (Dashboards). Defaults: `docs/plans/phase-9.md` (Q1–Q6).

The module only reads, through `repo.ts`. Each block checks the permission of its own source (`can(ctx, …)`), never
the role name, so the owner gets every block their permissions allow.

- **Who sees which board:** `dashboard.owner` (owner), `dashboard.manager` (owner, manager), `dashboard.accounts`
  (owner, accountant). The page picks boards with `can()` only. The manager never gets the company cash position
  or per-project positions.
- **`ownerBoard`** (needs `dashboard.owner` + `finance.view`) returns:
  - KPIs;
  - the hero: position = collected − spent; this month's and last month's delta;
  - the series: 12 Cairo months;
  - risk (`projectsAtRisk`: negative below `finance.lock.negativeTolerance`, as the lock engine; handed-over
    projects for the money reasons; silent = today's open SILENT_SITE exception);
  - decisions: payroll at MANAGER_REVIEWED, approval counts, the top 5 pending variances by over-cost.
- **`managerBoard`** (needs `dashboard.manager`) returns:
  - inbox counts: approvals (`approvals/repo.inboxCounts`, SQL `GROUP BY`, exact past any list cap), reports to
    review, open exceptions, custody spends, overtime;
  - today: checked in, on site, missed pings, the morning status per active site.
- **`accountantBoard`** (needs `dashboard.accounts` + `finance.view`) returns:
  - invoices due within 7 days (the list shows 10; the count and total cover all) and overdue (via
    `invoiceOpenAmount`);
  - open lock suggestions;
  - pending custody spends;
  - contractor payments this month;
  - the latest payroll run.
- **Money:** SQL sums of numeric columns returned as text, then `money.ts`. Never JS floats.
- **Time:** `receivedAt`, `occurredAt` and `paidAt` are timestamps. Bounds go through `cairoTimeToUtc(day, "00:00")`
  and grouping through `AT TIME ZONE 'Africa/Cairo'`. Dates (`dueDate`, `workDate`) use `asDbDate`.
- **UI:** `src/app/(staff)/dashboard/page.tsx` and `src/components/trust/charts/collected-spent.tsx` (Recharts with
  `dir="ltr"` and a details table fallback). The field "اليوم" cards (custody balance, open payslip) live in
  `src/app/(field)/field/page.tsx`.
- **Performance:** `scripts/perf/dashboard-queries.ts` on the 30-project seed (`scripts/perf/seed-scale.ts`). It fails
  when a p95 reaches 300 ms. Run it after changing any query here.
- **Tests:** `__tests__/phase9.int.test.ts` (boards against the ledgers across a Cairo month boundary, risk reasons,
  inbox counts) and `__tests__/phase9.test.ts` (`lastMonths`).
