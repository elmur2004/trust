# payroll — المرتبات

Spec: `docs/modules/08-payroll.md`; skill `.claude/skills/payroll-rules`; defaults `docs/plans/phase-8.md` (Q1–Q24).

- **Pure core**:
  - `policy.ts`: a zod discriminated union of LATE_TIER, EARLY_LEAVE, ABSENCE, MISSING_REPORT, MISSED_PING, OVERTIME and FIXED_INCENTIVE, plus `DEFAULT_POLICY_RULES`.
  - `compute.ts`: `computePayslip(inputs, policy)` returns lines with lineKey and evidence, anomalies and totals. `hashInputs` is the stable sha256 of the canonicalised inputs and the policy. No DB, no clock.
  - All money goes through `src/lib/money.ts`: `dayRate`, `hourlyRate`, `lineAmount`, `prorateLine`, `payslipTotals`.
- **Loader** (`inputs.ts`): every employee with a salary in force who was employed in the period. Reads attendance days (overtime minutes after the schedule end), OPEN/CONFIRMED exceptions, leave, the author's reports, APPROVED overtime, the payslip's manual lines and unconsumed earlier adjustments. An overtime request carries `schedule` only when it was recorded under another one than today's (the hash of other runs stays). `runHash` = every payslip hash + the policy version.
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
- `overtime.ts`: request and decide (four eyes), both capped at `measuredNow` (`measured.ts`, pure). The request keeps
  the schedule it was recorded under (`scheduleStart`/`scheduleEnd`, written once): limit and hourly rate come from
  it. Automatic overtime has no request, so it uses the present schedule. Compute pays
  `min(approved, measured now)` (a day with no usable departure measures 0), labels the line with both numbers and
  adds the non-blocking anomaly `OVERTIME_OVER_MEASURED`; the input carries `measured` only when it caps.
- **Custody paid back once:** at lock the RETURN is the line less what CARRIED disputes on it give back. A dispute
  carried after the lock is reduced by what the lock already owed (line − posted RETURN); the rest goes back to the
  custody account as an ADVANCE (`custody.postPayrollRefundInTx`). A dispute never makes a custody deduction larger.
- **DB** (`phase8_payroll`, `phase8_guards`):
  - `payroll_run_frozen()` freezes attendance days, exceptions, reports, leave, overtime and salaries from OWNER_APPROVED on (TS mirror `frozen.ts`, used by the attendance/report/fingerprint services);
  - transition trigger; provenance CHECKs; lines/payslips frozen when LOCKED/PAID; disputes only during the window; comments and adjustments insert-only except their resolution / consumption.
- **Reads** (`repo.ts`): `listRuns`, `runDetail`, `payslipDetail`, `policyVersions`, `overtimeQueue`. The employee gets `ownPayslips` / `ownPayslip`: own only, from DISPUTE_WINDOW, no comments.
- **Outputs**: `export.ts` (bank / cash / journal xlsx after approval), `pdf-data.ts` + `src/pdf/templates/payslip.tsx` (`/api/pdf/payslip/:id`).
- **Jobs**: `payroll.lock-window` (*/15), `payroll.reminders` (09:00).
- **Own payslip for office staff:** `/hr/my-payslip[/id]` reuses the field components (`office` prop: disputes are sent
  online, no outbox). Payslip notifications store `/hr/my-payslip/<id>`; `notifications/links.ts` turns it into the field
  address for field roles. An owner with an employee file sees their own too, but does not dispute it.
- **Evidence:** every line links to its source (`/payroll/evidence/[type]/[id]`, or `/reports/<id>`). A confirmed absence
  on a day that was corrected afterwards is not deducted; `payslipDetail().notDeducted` says why.
- **Manual days:** a live `ManualAttendance` with `outAt` is the known departure for `forgot` and overtime; without
  `outAt` the day stays unverifiable.
- **Overtime:** `cancelOvertime`: own pending request (recorder), or an approved one taken back with a reason
  (`overtime.approve`, not one's own unless owner); refused once payroll froze the day.
- **`deleteRun`:** only while never approved (`guard_payroll_comment` lets the review comments go with it); the audit row
  keeps the text of the comments.
- **Lock:** an adjustment already consumed by another run no longer blocks; the run locks as reviewed and a reversing
  adjustment is carried to the next month.
- **Exports:** `summary` (column per rule group and side, totals row), `bank`, `cash` (with account numbers), `journal`.
