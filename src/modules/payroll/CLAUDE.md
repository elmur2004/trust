# payroll — المرتبات

Spec: `docs/modules/08-payroll.md`; skill `.claude/skills/payroll-rules`; defaults `docs/plans/phase-8.md` (Q1–Q24).

- **Pure core**:
  - `policy.ts`: a zod discriminated union of LATE_TIER, EARLY_LEAVE, ABSENCE, MISSING_REPORT, MISSED_PING, OVERTIME and FIXED_INCENTIVE, plus `DEFAULT_POLICY_RULES`.
  - `compute.ts`: `computePayslip(inputs, policy)` returns lines with lineKey and evidence, anomalies and totals. `hashInputs` is the stable sha256 of the canonicalised inputs and the policy. No DB, no clock.
  - All money goes through `src/lib/money.ts`: `dayRate`, `hourlyRate`, `lineAmount`, `prorateLine`, `payslipTotals`.
- **Loader** (`inputs.ts`): every employee with a salary in force who was employed in the period. Reads attendance days (overtime minutes after the schedule end), OPEN/CONFIRMED exceptions, leave, the author's reports, APPROVED overtime, the payslip's manual lines and unconsumed earlier adjustments. `runHash` = every payslip hash + the policy version.
- **Service** (`service.ts`), lock order run → payslips/lines → custody accounts:
  - `createRun` (calendar month, not future; payout = next month's payout day; window hours snapshot);
  - `computeRun` (latest policy; replaces lines; manual lines kept; reviews cleared);
  - `addManualLine` / `removeManualLine` / `setCustodyDeduction` (COMPUTED only; never one's own payslip unless OWNER);
  - `addComment` / `resolveComment`;
  - `accountantReview` → `managerReview` → `ownerApprove` (each re-hashes: STALE_INPUTS; open comments block; the accountant's step also needs no NEGATIVE_NET/OPEN_EXCEPTIONS). Owner approval = DISPUTE_WINDOW + `disputeWindowEndsAt`;
  - `sendBack`;
  - `openDispute` / `resolveDispute` (ADJUSTED only in the window; CARRIED → `PayrollAdjustment`; REJECTED);
  - `lockRunNow` / `lockDueRuns` (after the window; custody RETURN via `custody.postPayrollReturnInTx`; adjustments consumed);
  - `markPaid`, `savePolicy`, `payrollReminders`.
- `overtime.ts`: request (capped at the measured minutes) and decide (four eyes).
- **DB** (`phase8_payroll`, `phase8_guards`):
  - `payroll_run_frozen()` freezes attendance days, exceptions, reports, leave, overtime and salaries from OWNER_APPROVED on (TS mirror `frozen.ts`, used by the attendance/report/fingerprint services);
  - transition trigger; provenance CHECKs; lines/payslips frozen when LOCKED/PAID; disputes only during the window; comments and adjustments insert-only except their resolution / consumption.
- **Reads** (`repo.ts`): `listRuns`, `runDetail`, `payslipDetail`, `policyVersions`, `overtimeQueue`. The employee gets `ownPayslips` / `ownPayslip`: own only, from DISPUTE_WINDOW, no comments.
- **Outputs**: `export.ts` (bank / cash / journal xlsx after approval), `pdf-data.ts` + `src/pdf/templates/payslip.tsx` (`/api/pdf/payslip/:id`).
- **Jobs**: `payroll.lock-window` (*/15), `payroll.reminders` (09:00).
