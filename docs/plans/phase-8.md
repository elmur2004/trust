# Phase 8 plan — payroll (المرتبات)

Spec: `docs/modules/08-payroll.md`; skill `.claude/skills/payroll-rules`. Planned with the `spec-planner` agent; applied defaults are recorded as "owner to confirm" in `docs/00-requirements.md` §5.

## Order (as built)

1. Migration `20261129210000_phase8_payroll`:
   - Employee bank fields; salary history checked and insert-only.
   - Run review/paid provenance and a full transition trigger: frozen from the owner's approval; never LOCKED with a negative net.
   - Payslip inputs hash, anomalies, adjusted flag and totals CHECK.
   - Line key, values CHECK and a closed rule set.
   - `PayrollComment` and `PayrollAdjustment`.
   - Dispute author/outcome, one PENDING per line, opened only during the window.
   - Overtime provenance, one live request per day, a guard, the payroll freeze.
   - `CustodyTransaction.payslipLineId`.
   - `payroll_run_frozen()`: attendance days, exceptions, reports, leave and overtime are frozen from the owner's approval, not only after the lock.
2. Migration `20261129211000_phase8_guards`: a salary row is refused only when it changes a payslip the employee already has in an approved/locked run.
3. Pure core:
   - `money.ts`: `dayRate`, `hourlyRate`, `lineAmount`, `prorateLine`, `payslipTotals`.
   - `payroll/policy.ts`: a zod discriminated union of 7 kinds, tier validation, `DEFAULT_POLICY_RULES`.
   - `payroll/compute.ts`: `computePayslip` and `hashInputs`. No DB, no clock.
4. Services:
   - `payroll/inputs.ts` (loader, run hash).
   - `payroll/service.ts`: create, compute (latest policy; manual lines kept; reviews cleared), manual and custody lines, comments, the review chain with stale-input checks, send back, owner approval opening the window, disputes (adjust / carry / reject), lock (custody RETURN once, adjustments consumed), paid, policy versions, reminders.
   - `payroll/overtime.ts`; `employees/service.ts`.
5. Reads: `payroll/repo.ts` (staff runs and payslips; the employee's own payslips from the window on, without comments); `employees/repo.ts`.
6. Outputs:
   - Payslip PDF (`/api/pdf/payslip/:id`: staff, or the employee from the window on).
   - xlsx bank / cash (with a signature column) / accounting summary (`/api/payroll/:runId/export/:kind`, after approval).
7. UI:
   - Staff: `/payroll` (runs; exception-first run page with the clean ones folded; payslip with evidence, manual line, custody deduction, comments; disputes; exports), `/payroll/overtime`, `/payroll/policy` (owner editor, version history), `/hr/employees` (list, new, profile, salary history).
   - Field: المزيد → قسيمة المرتب; the payslip; a dispute per line through the outbox.
8. Worker: `payroll.lock-window` every 15 min; `payroll.reminders` at 09:00.
9. Seed `prisma/seed-payroll.ts`.
10. Tests:
    - unit: compute fixtures 14 (boundaries, free lates, proration, raise mid-month, DST weeks, determinism, policy validation);
    - integration: payroll 4;
    - e2e 3: the review chain with send back, evidence + exports, a dispute at 390 px.
11. Reviews.

## Defaults (Q1–Q24)

| #   | Topic                       | Default applied                                                                                                                                                                                                                                                                                                   |
| --- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Who writes the policy       | The owner only (`payroll.policy`). Every save is a new immutable version. A run uses the latest version at each compute; from review on, it keeps the version it was computed with.                                                                                                                               |
| Q2  | Day rate                    | Base salary ÷ the version's `daysPerMonth` (30). Allowances are not part of it.                                                                                                                                                                                                                                   |
| Q3  | Late tiers                  | Within 15 min no deduction; 16–30 → ¼ day; 31–60 → ½; over 60 → 1 day. A boundary minute falls in the lower tier. Minutes come from the attendance day (late from the schedule start).                                                                                                                            |
| Q4  | Free lates                  | 0 by default. When set, the first N late days in the first tier (by date) are not deducted.                                                                                                                                                                                                                       |
| Q5  | What deducts                | Only CONFIRMED late, early-leave, absence and missed-ping exceptions. An OPEN one is shown as an anomaly and blocks the accountant's review.                                                                                                                                                                      |
| Q6  | Leave                       | Annual, sick and mission are paid. Unpaid leave deducts one day per working day (weekend and holidays excluded). No leave balances yet.                                                                                                                                                                           |
| Q7  | Reports                     | MISSING and REJECTED deduct ¼ day, at most once per work date. A missing report accepted with an excuse does not count. Unreviewed ones are an anomaly.                                                                                                                                                           |
| Q8  | Pings                       | Confirmed missed pings only (¼ day each). Late answers and push-disabled never deduct.                                                                                                                                                                                                                            |
| Q9  | Overtime                    | Recorded by the manager/accounts for an employee and day, capped at the minutes after the schedule end when the day has a check-out. Approved by the manager or owner, never one's own or one they recorded (the owner excepted). Pays 1.5 × hourly (day rate ÷ scheduled hours). Only approved overtime is paid. |
| Q10 | Fixed incentive             | Closed conditions: "no deduction" or "no absence and no late". Paid only for a whole month. Policy v1 has none.                                                                                                                                                                                                   |
| Q11 | Custody deduction           | The accountant may deduct up to the approved custody balance. It becomes a custody RETURN when the run locks, once.                                                                                                                                                                                               |
| Q12 | Manual lines                | Bonus, advance repayment, penalty, each with a note. Added by the accountant/owner, kept across recomputes. Nobody edits their own payslip (the owner excepted).                                                                                                                                                  |
| Q13 | Employees without the app   | Included when they have a salary in force. No attendance means no deduction plus a "مفيش حضور متسجل" anomaly. The owner has no salary row and is skipped.                                                                                                                                                         |
| Q14 | Proration                   | A partial month pays base ÷ calendar days × days employed; a full month is exactly the salary. A salary change splits the month at its date; each deduction uses the day rate in force that day.                                                                                                                  |
| Q15 | Period and payout           | Calendar month. `payroll.payoutDay` stays 2 (transcript: "يوم اتنين في الشهر مثلا"); the payout date of a run is the next month's payout day, stored at creation and editable at "اتصرف". The owner should confirm whether reviews plus the 48 h window fit before the 2nd.                                       |
| Q16 | Review chain and send back  | Accountant → manager → owner. Manager or owner can send it back with a comment (status COMPUTED, reviews cleared). Open comments block the next step until the accountant marks them resolved.                                                                                                                    |
| Q17 | Stale inputs                | Each review step re-hashes the inputs and refuses with STALE_INPUTS if anything changed since the compute. From the owner's approval the period is frozen.                                                                                                                                                        |
| Q18 | Dispute window              | The owner's approval opens a 48 h window (`payroll.disputeWindowHours`) in which employees see their payslip and can dispute a line. The transcript reads more like the managers' 48 h to edit; the spec's employee window is kept.                                                                               |
| Q19 | Unresolved disputes at lock | The run locks on time; a dispute still pending can later be rejected, or its difference carried to the next run.                                                                                                                                                                                                  |
| Q20 | Adjusting in the window     | Only the disputed line changes; payslip and run totals follow; the payslip is flagged "اتعدلت بعد الاعتماد" and the owner is notified.                                                                                                                                                                            |
| Q21 | Rounding and net            | Rate 4 dp, qty 3 dp, each line rounded to 2 dp, totals = Σ lines. A negative net is an anomaly, blocks the review and the lock.                                                                                                                                                                                   |
| Q22 | Legal cap                   | No automatic cap. More than 5 days of disciplinary deductions in a month is flagged (to confirm with the accountant against the labour law).                                                                                                                                                                      |
| Q23 | Payslip visibility          | From the dispute window on, in the field app (المزيد → قسيمة المرتب) and as a PDF; own payslip only, no reviewer comments.                                                                                                                                                                                        |
| Q24 | Notifications               | Each step notifies the next role. Employees are notified when the window opens and when they are paid; the accountant when a dispute arrives; the author when it is answered. A daily 09:00 reminder goes to whoever holds the run, and to the accountant on the day the window closes.                           |

## Not built in this phase (follow-ups)

- Leave balances and a leave request flow; a field self-request for overtime.
- Per-employee payslip PDFs in bulk, and email/WhatsApp delivery.
- A "PurchaseInvoice" (supplier bills) module, deferred since phase 4.
