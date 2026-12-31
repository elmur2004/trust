# M6 — Attendance with GPS geofence (الحضور والانصراف)

## Honest limit (read first)

A browser cannot detect mock-location apps. On a rooted Android phone any web check can be fooled. The PWA design is **deterrence + evidence for human review**; anything suspicious becomes an exception the manager sees with a map and the photo. Strong mock-location detection arrives with the native app (phase 2).

## Check-in flow (field PWA, online only)

1. Engineer opens Today → taps **تشيك إن** on the project (or picks among assigned projects; nearest first).
2. Client calls `POST /api/v1/field/attendance/challenge` → server returns `{ nonce, expiresAt (90 s), projectId, radiusM }`.
3. Client collects **5 position samples over ~10 s** with `enableHighAccuracy: true, maximumAge: 0, timeout: 15000`,
   keeps watching while the photos are taken and sends the newest ones.
4. Client opens the camera with `getUserMedia` (no file picker, no gallery). Takes **one selfie and one site photo**. The frame is stamped (canvas) with nonce, time and project code before upload.
5. `POST /api/v1/field/attendance/check-in` with samples, photos, nonce, deviceId, clientMutationId.
6. Server checks (all server-side, all logged in `GeofenceCheck`):

| Check           | Rule                                                                                                | Result                                    |
| --------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Nonce           | exists, unused, not expired, same user                                                              | reject                                    |
| Freshness       | newest sample ≤ 30 s old vs server time                                                             | reject                                    |
| Accuracy        | best accuracy ≤ `attendance.maxAccuracyM` (default 100)                                             | reject ("الإشارة ضعيفة، اطلع مكان مفتوح") |
| Distance        | haversine(best sample, site) ≤ radius + min(accuracy, 50)                                           | reject ("أنت بره نطاق الموقع بـ X متر")   |
| Jitter          | zero variance across samples to 7 decimals, or accuracy exactly 0/1                                 | flag                                      |
| Speed           | implied speed from the previous event > 150 km/h                                                    | flag                                      |
| Device          | deviceId not registered for this user                                                               | flag (new device)                         |
| Photo duplicate | perceptual hash near-duplicate of this user's last 30 days                                          | flag                                      |
| IP              | address registered outside Egypt (`attendance.flagForeignIp`; datacenter networks are not detected) | soft flag                                 |

7. Success → `AttendanceSession` opened, tasks for today unlock, server time is the official time.

## Check-out

Same position and nonce checks (selfie optional, site photo required). It still works if the site was put on hold during
the day, or if the engineer was moved to another site after checking in (then this site's report is not asked for). The daily report must be submitted or marked incomplete with a reason before check-out completes (M7). Forgetting to check out → the system auto-closes at `attendance.autoCloseAt` (default 23:59) with an exception "لم يسجل خروج".

## Multi-site days

Check-out of site A → check-in to site B. Time between = travel time (reported separately, counted as work by default, configurable).

## Random pings

- 2–4 per working day per engineer (configurable), at random times inside the engineer's open session.
- Push notification "أكد مكانك" → the engineer has **10 min** (OK), **10–30 min** (late), beyond = missed.
- Ping response = fresh position (same checks) + site photo.
- Missed or failed ping → `AttendanceException` (never an automatic deduction). The manager confirms or dismisses; only confirmed exceptions reach payroll.
- Pings are skipped when the engineer has no push subscription; that itself is an exception ("الإشعارات مقفولة").

## Morning status (7:00–7:30)

Between `attendance.morningWindow` the engineer posts site photos or a status (`RUNNING`, `MATERIALS_ON_THE_WAY`, `NO_WORK_TODAY` + reason). At 7:35 the manager sees a list: sites running · sites with a reason · sites silent, with each post's time, late mark and
photos. No reminder and no silent-site flag on weekends, holidays or for someone on leave.
The reminder goes out 5 minutes before the window in Settings opens and the list 5 minutes after it closes (06:55 and 7:35 by default), once a day each. Only engineers who still work the site are reminded or flagged (account on, role still site engineer, not past their last working day); a site with none left is still listed as silent.

A status written without signal keeps the day it was written on: delivered the following day it is recorded for that day and marked late (the new day stays silent until somebody posts); older than that, it is refused.

## Office staff (fingerprint device)

- Upload the device Excel/CSV export (`FingerprintImport`). Keep raw rows. A date written as text is read day first (29/11/2026) or as 2026-11-29.
- Normalize per employee per workDate (Africa/Cairo): first in, last out, punches list.
- Detect and show **only problems**: missing in, missing out, duplicate punches within 2 min (merged, info only), out without in, late beyond grace, early leave, absence on a working day.
- HR (accountant/manager) resolves each problem: accept, mark as leave, mark as mission, or confirm as violation.

Office corrections (until payroll approves the month): HR records leave or a mission for a day or a range, or corrects
a day by hand (arrival, departure, reason); a correction wins over missing punches and can be cancelled with a reason.
A new phone is approved or refused ("اعتمد الموبايل" / "ارفض الموبايل"). Days are derived again after a holiday or a
work-schedule change (this month and last month).

- A leave uses working days only: a weekend or holiday inside it stays a weekend or holiday. A mission counts on any day.
  Someone who shows up on a leave or mission day is neither late nor early.
- A device number entered late: the punches between the hiring date and the end date become the employee's, and the
  working days of those files without a punch are absences to review.
- A device number typed wrong: correct it, then "رجّع البصمات" on the employee page gives the old number's punches back to
  whoever owns that number; both people's days are derived again. Days of an approved payroll month stay as they are.
- Whoever imports a file that holds their own punches (not the owner): the punches count, and the owner is notified.
- Refusing or revoking a phone signs that person out of every device; a flag about a phone, photo, address or GPS can
  still be decided after payroll approves the month, because it never changes a payslip.

## Daily attendance model

`AttendanceDay(employeeId, workDate, status, firstIn, lastOut, workedMinutes, lateMinutes, earlyLeaveMinutes, source: FIELD|FINGERPRINT|MANUAL, exceptionsCount)` is derived and recomputed when sources change. Payroll reads only `AttendanceDay` + confirmed exceptions.

## Settings

`radiusDefaultM=100`, `maxAccuracyM=100`, `nonceTtlSec=90`, `sampleCount=5`, `pingsPerDay=2..4`, `pingOkMin=10`, `pingLateMin=30`, `morningWindow=07:00–07:30`, `autoCloseAt=23:59`, `flagForeignIp=true`. Work hours, weekend days and the late grace belong to each work schedule (الإعدادات → الدوام والإجازات).

## Onboarding the engineer (critical on iPhone)

First login walks through: allow location → allow camera → add to Home Screen (iOS: Safari → Share → Add to Home Screen; web push only works after this on iOS) → allow notifications → test ping. Show a status card on Today if any permission is missing.
The setup screen opens by itself once per person per phone and stays reachable from "More". A device belongs to a person,
not a browser; only a person's first device ever is approved by itself.

## Acceptance

- Playwright with mocked geolocation: inside radius passes; 101 m outside with accuracy 10 fails; accuracy 150 fails; replayed nonce fails.
- Unit tests for haversine, distance-with-accuracy rule, jitter detection, speed check, workDate in Africa/Cairo across DST.
- A missed ping never changes a payslip until a manager confirms it.
