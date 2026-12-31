# M8 — Payroll (المرتبات)

## Goal

The accountant stops building payroll in Excel. The system computes, everyone reviews **only exceptions**, and the owner approves. The payout day is fixed and known.

## Inputs

- `Employee`: base salary (history table `SalaryHistory`), work schedule, hire date, allowances, payment method.
- `AttendanceDay` rows for the period + **confirmed** `AttendanceException`s.
- Daily report statuses (M7).
- Approved `OvertimeRequest`s (or auto overtime if policy says so). A request keeps the schedule it was recorded under: its limit and its hourly rate come from that schedule, also when the employee moved to another one since. Automatic overtime has no request, so it uses the schedule in force when the run is computed.
- Custody balances to deduct (optional, accountant chooses per case).
- Manual lines (bonus, advance repayment, penalty) with a note.

## Policy (لائحة) — closed set of typed rules

Stored as `PolicyVersion` (immutable JSON validated by a zod discriminated union). Each payroll run references one version. Kinds:

| Kind              | Default                                                             | Parameters                           |
| ----------------- | ------------------------------------------------------------------- | ------------------------------------ |
| `LATE_TIER`       | 15–30 min = ¼ day, 30–60 = ½ day, > 60 = 1 day (after 15 min grace) | tiers, grace, monthly free lates     |
| `ABSENCE`         | 1 day salary per absence without leave                              | multiplier                           |
| `MISSING_REPORT`  | ¼ day per missing or rejected report                                | amount in days, which statuses count |
| `MISSED_PING`     | ¼ day per confirmed missed ping                                     | amount                               |
| `EARLY_LEAVE`     | same tiers as late                                                  | tiers                                |
| `OVERTIME`        | 1.5× hourly after schedule end, approval required                   | multiplier, requiresApproval         |
| `FIXED_INCENTIVE` | e.g. full-attendance bonus if no exceptions                         | amount, condition                    |

Day rate = base salary / `payroll.daysPerMonth` (default 30). Hourly = day rate / scheduled hours.
**Compute is a pure function**: `computePayslip(inputs, policyVersion) → PayslipLine[]`. Same inputs → same output (`inputsHash`). Every line has `ruleKind`, `qty`, `rate`, `amount`, and `evidenceType/evidenceId` (attendance day, report, exception, overtime request).

## Run lifecycle

`DRAFT → COMPUTED → ACCOUNTANT_REVIEWED → MANAGER_REVIEWED → OWNER_APPROVED → DISPUTE_WINDOW (48 h) → LOCKED → PAID`

- Recompute is allowed until OWNER_APPROVED.
- Review screens show only employees with deductions, anomalies or manual lines; "everyone else is clean (34)" collapsed.
- Each reviewer can comment on a line or an employee; comments send it back to the accountant.
- During the dispute window employees see their payslip (field app) and can dispute a line with a reason → `PayrollDispute` → accountant resolves (adjust line or reject with reply).
- LOCKED: immutable. Corrections go to the next month as adjustment lines.
- Payout date setting (e.g. day 2). Reminder notifications to each approver.

## Outputs

Payslip PDF per employee (Arabic), run summary, bank/cash sheet export (xlsx), journal summary for the accountant.

## Acceptance

- Fixture-based tests for each rule kind, combinations, and boundaries (exactly 15 min late, DST day).
- Recompute determinism: identical inputs hash → identical lines.
- A locked run rejects any write at the service layer (test), not only in the UI.

Decided defaults (pending the owner's confirmation): a run that was never approved can be deleted (its review comments stay in the audit log); the recorder cancels their own pending overtime and an approver can take an approved one back with a reason until payroll freezes the day; salaries are voided, not deleted, and hire or end dates cannot change under an approved payslip; an adjustment already paid by another run does not block the lock and is reversed next month. Payroll pays no more overtime for a day than the day now measures (both numbers on the line, flagged on the run), and approval checks the same limit. What a carried dispute already gave back on a custody line is not owed again at lock. Changing or clearing the file link of an owner, manager or accountant account is the owner's only.
