# M6 — Attendance with GPS geofence (الحضور والانصراف)

## Honest limit (read first)
A browser cannot detect mock-location apps. On a rooted Android phone any web check can be fooled. The PWA design is **deterrence + evidence for human review**; anything suspicious becomes an exception the manager sees with a map and the photo. Strong mock-location detection arrives with the native app (phase 2).

## Check-in flow (field PWA, online only)
1. Engineer opens Today → taps **تشيك إن** on the project (or picks among assigned projects; nearest first).
2. Client calls `POST /api/v1/field/attendance/challenge` → server returns `{ nonce, expiresAt (90 s), projectId, radiusM }`.
3. Client collects **5 position samples over ~10 s** with `enableHighAccuracy: true, maximumAge: 0, timeout: 15000`.
4. Client opens the camera with `getUserMedia` (no file picker, no gallery). Takes **one selfie and one site photo**. The frame is stamped (canvas) with nonce, time and project code before upload.
5. `POST /api/v1/field/attendance/check-in` with samples, photos, nonce, deviceId, clientMutationId.
6. Server checks (all server-side, all logged in `GeofenceCheck`):

| Check | Rule | Result |
|---|---|---|
| Nonce | exists, unused, not expired, same user | reject |
| Freshness | newest sample ≤ 30 s old vs server time | reject |
| Accuracy | best accuracy ≤ `attendance.maxAccuracyM` (default 100) | reject ("الإشارة ضعيفة، اطلع مكان مفتوح") |
| Distance | haversine(best sample, site) ≤ radius + min(accuracy, 50) | reject ("أنت بره نطاق الموقع بـ X متر") |
| Jitter | zero variance across samples to 7 decimals, or accuracy exactly 0/1 | flag |
| Speed | implied speed from the previous event > 150 km/h | flag |
| Device | deviceId not registered for this user | flag (new device) |
| Photo duplicate | perceptual hash near-duplicate of this user's last 30 days | flag |
| IP | non-Egypt or datacenter ASN | soft flag |
| Passkey | if `attendance.requirePasskey` is ON, WebAuthn assertion required | reject |

7. Success → `AttendanceSession` opened, tasks for today unlock, server time is the official time.

## Check-out
Same position and nonce checks (selfie optional, site photo required). The daily report must be submitted or marked incomplete with a reason before check-out completes (M7). Forgetting to check out → the system auto-closes at `attendance.autoCloseAt` (default 23:59) with an exception "لم يسجل خروج".

## Multi-site days
Check-out of site A → check-in to site B. Time between = travel time (reported separately, counted as work by default, configurable).

## Random pings
- 2–4 per working day per engineer (configurable), at random times inside the engineer's open session.
- Push notification "أكد مكانك" → the engineer has **10 min** (OK), **10–30 min** (late), beyond = missed.
- Ping response = fresh position (same checks) + site photo.
- Missed or failed ping → `AttendanceException` (never an automatic deduction). The manager confirms or dismisses; only confirmed exceptions reach payroll.
- Pings are skipped when the engineer has no push subscription; that itself is an exception ("الإشعارات مقفولة").

## Morning status (7:00–7:30)
Between `attendance.morningWindow` the engineer posts site photos or a status (`RUNNING`, `MATERIALS_ON_THE_WAY`, `NO_WORK_TODAY` + reason). At 7:35 the manager sees a list: sites running · sites with a reason · sites silent.

## Office staff (fingerprint device)
- Upload the device Excel/CSV export (`FingerprintImport`). Keep raw rows.
- Normalize per employee per workDate (Africa/Cairo): first in, last out, punches list.
- Detect and show **only problems**: missing in, missing out, duplicate punches within 2 min (merged, info only), out without in, late beyond grace, early leave, absence on a working day.
- HR (accountant/manager) resolves each problem: accept, mark as leave, mark as mission, or confirm as violation.

## Daily attendance model
`AttendanceDay(employeeId, workDate, status, firstIn, lastOut, workedMinutes, lateMinutes, earlyLeaveMinutes, source: FIELD|FINGERPRINT|MANUAL, exceptionsCount)` is derived and recomputed when sources change. Payroll reads only `AttendanceDay` + confirmed exceptions.

## Settings
`radiusDefaultM=100`, `maxAccuracyM=100`, `nonceTtlSec=90`, `sampleCount=5`, `pingsPerDay=2..4`, `pingOkMin=10`, `pingLateMin=30`, `graceLateMin=15`, `workStart`, `workEnd`, `morningWindow=07:00–07:30`, `requirePasskey=false`, `autoCloseAt=23:59`.

## Onboarding the engineer (critical on iPhone)
First login walks through: allow location → allow camera → add to Home Screen (iOS: Safari → Share → Add to Home Screen; web push only works after this on iOS) → allow notifications → test ping. Show a status card on Today if any permission is missing.

## Acceptance
- Playwright with mocked geolocation: inside radius passes; 101 m outside with accuracy 10 fails; accuracy 150 fails; replayed nonce fails.
- Unit tests for haversine, distance-with-accuracy rule, jitter detection, speed check, workDate in Africa/Cairo across DST.
- A missed ping never changes a payslip until a manager confirms it.
