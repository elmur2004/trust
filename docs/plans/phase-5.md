# Phase 5 — Field PWA + attendance: plan

> Produced by the `spec-planner` agent on 2026-11-29. Defaults applied (owner to confirm, `docs/00-requirements.md` §5 "Phase 5 decisions").

## Spec points settled

- "101 m outside" = 101 m beyond the fence edge (radius + min(accuracy, 50)); boundary tests at the edge.
- Device ids are issued by the server (`POST /api/v1/field/devices`), kept in IndexedDB + a cookie.
- Photo near-duplicates use a synchronous 64-bit dHash at upload (pHash job later).
- Working hours come from `WorkSchedule`; `AttendanceDay.exceptionsCount` added.
- Check-out requiring the daily report is a phase 6 hook (`attendance.checkoutRequiresReport=false`).

## Defaults (owner to confirm)

| #   | Topic            | Default                                                                                                               |
| --- | ---------------- | --------------------------------------------------------------------------------------------------------------------- |
| Q1  | Fence            | inside = distance ≤ radius + min(accuracy, 50); the message gives metres beyond that edge                             |
| Q2  | Site coordinates | never sent to the field client; "nearest first" is sorted on the server                                               |
| Q3  | Which projects   | check-in only on ACTIVE projects with a geofence                                                                      |
| Q4  | Who              | site engineers at member projects; storekeepers at any ACTIVE site                                                    |
| Q5  | Employee         | every field user needs an Employee row (created with the account); else 422 `NO_EMPLOYEE`                             |
| Q6  | Devices          | first device auto-approved; later devices raise `NEW_DEVICE` (manager approves from the exception)                    |
| Q7  | Rejections       | every attempt is logged; one exception per user/day/kind after ≥ 3 rejections                                         |
| Q8  | Ping answers     | retries allowed until the late deadline; first pass decides OK/LATE; none → MISSED (no attempt) or FAILED             |
| Q9  | Ping quota       | random in [min, max] per user per day; each session plans the remaining quota                                         |
| Q10 | Payroll          | deducts only from CONFIRMED exceptions; AttendanceDay is evidence                                                     |
| Q11 | Decisions        | final; corrections via leave records / manual day until payroll locks                                                 |
| Q12 | Travel           | gap between sites on the same day, capped at 120 min, counted as work by default                                      |
| Q13 | Morning status   | outbox-able; judged on capturedAt (clamped); late allowed and marked; one per site per day, last write wins           |
| Q14 | Passkey / IP     | deferred to phase 9 (`requirePasskey` stays false); IP + user agent stored                                            |
| Q15 | Auto-close       | checkOutAt = max(checkIn, workDate autoCloseAt Cairo) + `NO_CHECKOUT`; a stale session is closed by the next check-in |
| Q16 | Fingerprint      | mapping wizard like the catalog import; punches read as Cairo wall clock; duplicates ≤ 2 min merged (info)            |
| Q17 | Service worker   | esbuild + Serwist runtime (`scripts/build-sw.mjs`), not `@serwist/next` (webpack-only; Next 16 builds with Turbopack) |

## Lock order / idempotency

Check-in / check-out / ping response: replay by `GeofenceCheck.clientMutationId` → advisory lock per user → consume the nonce (conditional UPDATE) → session or ping row → device → media → GeofenceCheck → session/ping → exceptions (`dedupeKey` ON CONFLICT DO NOTHING) → `deriveDay` (advisory lock per employee/day) → enqueue jobs in the transaction. A rejection commits its evidence and returns 4xx. Ping send/expire: conditional updates by expected status. Exception decision: exception row → leave record → day. Fingerprint commit: advisory lock → import (sha256 unique) → rows ON CONFLICT DO NOTHING → days sorted.

## Tests first

Unit: geo (Cairo), fence boundary, accuracy, stale/future samples, jitter, speed, workDate across DST, ping planner/outcome, day derivation, fingerprint normalisation, dHash. Integration: challenge authz/TTL, pass → session + photos, replayed/expired/foreign nonce, idempotent retry, concurrent check-ins, flags → exceptions (dedupe), check-out + cancelled pings + travel, auto-close, pings (skipped/OK/LATE/MISSED, race), payroll acceptance (missed ping never deducts until confirmed; locked run → 423), morning status, fingerprint import, authz, raw-SQL attacks. e2e (390 px, mocked geolocation + fake camera): inside passes, outside/accuracy messages, replayed nonce 409, offline outbox, manager confirms an exception.

## Deferred

Chunked uploads, real pHash job, watermark/gallery/zip, orphan sweep and selfie retention (phase 6); tasks unlocking after check-in and report-before-check-out (phase 6); payroll consuming `attendanceSummary` (phase 8); passkey, IP/ASN flag, settings editor, dashboard today board (phase 9).
