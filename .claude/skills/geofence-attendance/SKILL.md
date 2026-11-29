---
name: geofence-attendance
description: Implementation details of GPS-fenced check-in/check-out, random location pings, anti-spoofing checks, morning status and AttendanceDay derivation. Use when working on attendance, pings or the exception queue.
---

Read `docs/modules/06-attendance-geofence.md` first; thresholds come from settings (`attendance.*`).

Server pieces:
- `src/lib/geo.ts`: `haversineM(a, b)`, `withinFence(best, site, radiusM)` = distance ≤ radius + min(accuracy, 50), `pickBestSample(samples)` (lowest accuracy among samples ≤ 30 s old), `isJitterSuspect(samples)` (all identical to 7 dp or accuracy ∈ {0,1}), `impliedSpeedKmh(prev, curr)`.
- `attendance/service.issueChallenge(ctx, projectId, kind)` → nonce (crypto random 32 bytes, base64url), TTL 90 s.
- `attendance/service.checkIn(ctx, input)`: consume nonce atomically (`UPDATE … SET usedAt=now() WHERE nonce=$1 AND usedAt IS NULL AND expiresAt > now()`), run checks, always write `GeofenceCheck`, on pass create `AttendanceSession` (partial unique index blocks a second open session), link selfie + site photo media, create flags as `AttendanceException`, schedule pings job.
- Photo duplicates: compute pHash in the media job; compare Hamming distance ≤ 6 against the user's last 30 days.
- Pings: on check-in, schedule N random times between now+45 min and planned end − 30 min, min 60 min apart. Job sends push; status transitions by response time; MISSED → exception (OPEN). Never touch payroll directly.
- `attendance.deriveDay(employeeId, workDate)`: rebuild `AttendanceDay` from sessions, fingerprint rows, leaves, holidays, schedule. Idempotent; called after any source change.

Client pieces (field PWA):
- `navigator.geolocation.watchPosition` with `{ enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }`, collect 5 samples over ~10 s, then clear.
- Camera via `getUserMedia({ video: { facingMode: "user" | "environment" } })`, draw to canvas, stamp nonce + time + project code, export JPEG 0.8. No `<input type=file>` anywhere in attendance.
- Clear Arabic errors for each server reason code.

Tests: geo unit tests (incl. Cairo coordinates), nonce replay, expired nonce, accuracy reject, fence reject, flags created, Playwright `setGeolocation` inside/outside.
