---
name: payroll-rules
description: How payroll policy rules are typed, versioned and computed (pure function with evidence), and how the run lifecycle and disputes work. Use when editing payroll, policy rules, or anything that feeds deductions and incentives.
---

- Rules are a zod discriminated union in `src/modules/payroll/policy.ts`:
  `LATE_TIER | EARLY_LEAVE | ABSENCE | MISSING_REPORT | MISSED_PING | OVERTIME | FIXED_INCENTIVE`. No free-form expressions.
- `PolicyVersion.rules` stores the validated array; editing the policy in settings creates a new version (immutable).
- `computePayslip(inputs, policy): PayslipLine[]` is pure — no DB, no clock. Inputs: base salary, allowances, schedule, AttendanceDay[], confirmed exceptions, report statuses, approved overtime, manual lines, custody deduction choice.
- Day rate = (base + allowances if policy says) / daysPerMonth; hourly = day rate / scheduled hours. Amounts via `money.ts`.
- Each line: `{ kind, ruleKind, label (ar), qty, rate, amount, evidenceType, evidenceId }`.
- `computeRun(runId)` loads inputs, hashes them (stable JSON → sha256) into `inputsHash`, replaces lines only while status < OWNER_APPROVED.
- Lifecycle transitions live in one state machine (`payroll/lifecycle.ts`) with role checks; DISPUTE_WINDOW ends 48 h after owner approval (job), then LOCKED. LOCKED/PAID → services throw `Locked`; DB trigger is the backstop.
- Disputes: employee opens on a line during the window; accountant resolves (adjust → recompute that payslip, or reject with reply).
Tests: fixtures per rule (boundaries: exactly grace minutes, 3 lates with free lates = 2, DST day), determinism (same hash → same lines), lock immutability.
