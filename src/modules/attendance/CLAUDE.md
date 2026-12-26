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
  `morningReminder`, `morningBoard` (SILENT_SITE). Both morning jobs run every 5 minutes and decide with
  `rules.morningDue` from `attendance.morningWindow` (from − 5 min; to + 5 min, board catches up until midnight);
  once a day is read from their notification rows (`data.workDate`) under an advisory lock per job. Team members:
  `employees/present.siteEngineersWhere`. Office days are finalised by fingerprint imports (every active
  fingerprint employee, from the previous import's last day).
- Fingerprint (`fingerprint.ts`): cells read as text, Cairo wall clock, identical rows dropped, ≤ 2 min duplicates
  flagged by identity; deriveDay sorts stored punches and merges ≤ 2 min across exports before judging problems.
- DB enforces: evidence frozen; ping transitions (SCHEDULED → SENT/SKIPPED/CANCELLED, SENT → OK/LATE/MISSED/FAILED/
  CANCELLED) decided only by the ping's own passing check; check-out fields as a group; selfies never client-visible;
  AttendanceDay / exceptions / leave records frozen inside LOCKED/PAID payroll runs.
- Payroll (phase 8) reads `AttendanceDay` + CONFIRMED exceptions only.
- **Office writes** (`office.ts`, `attendance.manage`, audited, own file only by the owner): `addLeave` / `deleteLeave`
  (day or range ≤ 92 days, no overlap, employee page `components/leave-card.tsx`), `saveManualDay` / `cancelManualDay`
  (`ManualAttendance`; a new correction cancels the live one; `components/day-dialog.tsx`, opened from the month sheet
  and the exceptions queue), `approveDevice` / `revokeDevice` (`devices-card.tsx`; revoking disables that phone's push
  subscription, all of them when no phone is left, and ends every session of that person: they sign in again).
  Approved/locked payroll days → `PAYROLL_DAY_LOCKED` (423), except the trust flags that never touch a payslip
  (NEW_DEVICE, FOREIGN_IP, DUPLICATE_PHOTO, PUSH_DISABLED, OUTSIDE_FENCE_ATTEMPT, POOR_ACCURACY, JITTER_SUSPECT,
  SPEED_SUSPECT): those stay decidable, so a phone nobody looked at before the month was approved can't block a check-in.
- `deriveDay` without presence: MISSION → HOLIDAY → WEEKEND → LEAVE → ABSENT (a leave across a weekend uses working
  days only). With presence on a leave or mission day there is no lateness and no early leave.
- After any correction use `core.rederiveInTx` (not `deriveDayInTx`): it removes a today/future day that has no
  evidence instead of storing an absence that has not happened. `office.rederiveStored` (holiday and schedule changes,
  called by `settings/calendar.ts`) re-derives stored days only; a schedule change reaches back to the 1st of last month.
- A manual day wins over sessions and punches for arrival/departure (source MANUAL); travel still comes from sessions.
- `raiseException` raises a cause again (`key#n`) after the system cleared it, or after the leave recorded for an
  absence was deleted; a person's other decisions are never repeated. `autoClear` covers the suffixed rows.
- `NEW_DEVICE`: DISMISS = approve the phone, CONFIRM = refuse it (revoked); a revoked phone used again raises one
  exception a day. `FOREIGN_IP` (check-in/out only, `attendance.flagForeignIp`, `ip.ts`): soft flag, once a day.
- Fingerprint: unknown headers → preview answers `needsMapping` + columns; the chosen `mapping` goes to preview and
  commit. Punches without an owner are linked (and days re-derived) by `linkFingerprintPunches` (called by
  `employees/service` after a save) and by any later import; importing the same file again only links. Only punches
  between the hiring date and the end date become the person's; linking also judges the working days of those files
  that have no punch. A number typed wrong: change it, then `releasePunches` (`components/numbers-card.tsx`) gives the
  old number's punches back and re-derives both people's days (payroll-approved days stay). Somebody other than the
  owner importing a file with their own punches notifies the owner (`attendance.ownImport`, `ownRows` in the audit).
- Month (`repo.monthSheet`, totals `rules.monthTotals`), one day (`repo.dayDetail`), Excel `export.ts` →
  `/api/attendance/sheet?month=`.
- The challenge returns `sampleCount` (`attendance.sampleCount`) for the phone to collect.
- **Phone**: `field/device.ts` `startSampling` keeps the GPS watch open until the attempt is sent (newest samples; a
  new fix if the phone went quiet). `ensureDeviceId` sends every id this browser remembers; `registerDevice` returns
  the caller's own live one or issues a new one (only a person's first device ever is auto-approved), so never cache an
  id without asking. Setup: `components/setup-state.ts` (true permission + subscription state), `setup-card.tsx` on
  Today (opens `/field/onboarding` once per person per phone, key `trust.setupSeen.<username>`; e2e `login` sets it),
  `onboarding.tsx` (real test push, resubscribe when it fails). Push goes through `lib/push/client`.
- Check-in needs an ACTIVE site the person is on; check-out and ping answers are allowed by the person's own open
  session (`service.assertSite`): the site may be on hold, or they may have been moved to another one meanwhile, and
  then the day's report is not asked for.
- A morning status keeps the Cairo day it was written on (`capturedAt`): delivered the next day it is filed under that
  day, late, and clears only that day's SILENT_SITE; older than yesterday → `MORNING_TOO_OLD`; a capture time in the
  future is replaced by the server clock. The last delivery wins, as for two posts on one day.
- **Phone, offline and writes** (`src/field`): `send.sendWrite(steps)` stores the steps in the outbox, sends them and
  answers for these steps only: `sent`, `queued` or `refused` (refused rows are removed, the form keeps the input).
  A row that names a refused row (its photo) is refused with it, never sent without it; `goesWith` makes the bin take
  them together, after a confirm. Today, tasks, report draft and custody are read through `cache.useCachedRead` (keys
  per user); only FORBIDDEN / NOT_FOUND drop a kept copy; a copy from another Cairo day is shown as today without its
  old content (`views.ts`). `pages.keepPages` keeps screens openable without signal; `forgetPages` (sign-out, another
  user) removes pages and reads, never queued writes. Check-in/out and pings stay online-only.
- Morning: `repo.morningSites` (a storekeeper only where on the team), photos named by id (`mediaIds`) or by their
  outbox key (`mediaRefs`); the board lists every active site with time, late mark and thumbnails. Reminder and
  SILENT_SITE skip weekends, holidays and leave.
- Tests: `__tests__/office.int.test.ts`, `__tests__/office-rules.test.ts`, `__tests__/phone.int.test.ts`, `__tests__/corrections.int.test.ts`, `__tests__/setup.test.ts`, `__tests__/jobs.int.test.ts`, `__tests__/morning.test.ts`, `src/field/__tests__/device.test.ts`, `__tests__/rules.test.ts`, `__tests__/attendance.int.test.ts`, `e2e/attendance.spec.ts`,
  `e2e/attendance.field.mobile.spec.ts`.
