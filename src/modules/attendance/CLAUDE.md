# attendance — الحضور والانصراف

Spec: `docs/modules/06-attendance-geofence.md`; plan/defaults: `docs/plans/phase-5.md` (Q1–Q17) and `docs/00-requirements.md` §5; skill: `.claude/skills/geofence-attendance`.

- **The client collects, the server decides.** `issueChallenge` (one-time nonce, per-user advisory lock, rate limit) →
  `checkIn` / `checkOut` / `respondToPing` → `runAttempt`: nonce → `evaluateCheck` (pure, `rules.ts`) → duplicate-photo
  flag → `guard` (already checked in/out, no open session, ping closed) → evidence (`GeofenceCheck` + photos) →
  `apply` → flags → `deriveDayInTx`. A refusal is a **committed** REJECTED check (evidence kept), never a throw that
  rolls the evidence back; HTTP status/messages in `http.ts`.
- Site coordinates never leave the server: field reads (`repo.fieldToday`) give `near: NEAR | CLOSE | FAR` only.
- `core.ts`: `raiseException` (dedupe by `dedupeKey`, refreshes OPEN detail), `autoClear`, `lockEmployeeDay`,
  `deriveDayInTx(tx, employeeId, workDate, { final })` — the only writer of `AttendanceDay`, under the employee-day
  advisory lock; lateness any time, early leave / absence / punch problems only when `final` (the day ended).
- Lock order: user attempt lock (`'att'`, userId) → employee-day locks (ascending dates) → session/ping FOR UPDATE →
  exception rows. `decideException` takes the employee-day lock before the exception row; outside deriveDay raise and
  clear with `raiseForDay` / `clearForDay` (lock + `exceptionsCount` refresh). Days inside LOCKED/PAID payroll runs
  are computed but never stored.
- Pings (`pings.ts`): planned per session from the daily quota; `sendPing` claims with FOR UPDATE SKIP LOCKED;
  SKIPPED + PUSH_DISABLED when nothing was delivered; `expirePing` only after `lateUntil` + `EXPIRY_GRACE_MS`;
  every close cancels SCHEDULED and SENT pings (`cancelOpenPings`). The worker sweeps every minute.
- Jobs (`jobs.ts`): `autoCloseDay` (finalises the day that ended and the `CATCH_UP_DAYS` − 1 before it, field roles),
  `morningReminder`, `morningBoard` (SILENT_SITE). Office days are finalised by fingerprint imports (every active
  fingerprint employee, from the previous import's last day).
- Fingerprint (`fingerprint.ts`): cells read as text, Cairo wall clock, identical rows dropped, ≤ 2 min duplicates
  flagged by identity; deriveDay sorts stored punches and merges ≤ 2 min across exports before judging problems.
- DB enforces: evidence frozen; ping transitions (SCHEDULED → SENT/SKIPPED/CANCELLED, SENT → OK/LATE/MISSED/FAILED/
  CANCELLED) decided only by the ping's own passing check; check-out fields as a group; selfies never client-visible;
  AttendanceDay / exceptions / leave records frozen inside LOCKED/PAID payroll runs.
- Payroll (phase 8) reads `AttendanceDay` + CONFIRMED exceptions only.
- Tests: `__tests__/rules.test.ts`, `__tests__/attendance.int.test.ts`, `e2e/attendance.spec.ts`,
  `e2e/attendance.field.mobile.spec.ts`.
