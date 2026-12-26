---
name: field-mutation
description: How to build an offline-tolerant, idempotent field-app write (task done, daily report, stock movement, custody spend, photo upload) — REST endpoint under /api/v1/field plus the Dexie outbox on the client. Use for any write made from the engineer PWA.
---

Server (`src/app/api/v1/field/<resource>/route.ts`):

- Auth via session cookie (Better Auth) — reject non-field roles.
- Body validated with the module's zod schema extended by `{ clientMutationId: z.string().uuid(), capturedAt: z.string().datetime() }`.
- Call the module service; the service upserts on `clientMutationId` (unique column) so retries return the original row with HTTP 200 (first time 201).
- Response: `{ ok: true, data }` or `{ ok: false, code, messageAr }` with HTTP status from `errors.ts`.
- Version prefix `/v1/` stays stable for the future Expo app.

Client (`src/field/outbox/`):

- `enqueue({ url, method, body, files? })` writes to Dexie table `outbox` with `clientMutationId = crypto.randomUUID()` and `capturedAt = new Date().toISOString()`.
- A sync loop sends in order, at once when the signal comes back (`online`) or the app is opened again, and every 30 s otherwise. Without signal it tries every 5–30 s; only a server in trouble (5xx/429/401) gets exponential backoff, up to 5 min. It keeps failed items with the error visible in the "قيد الإرسال" sheet.
- Photos and signatures: compress on device (max 2560 px, WebP/JPEG 0.8), one upload each with its own `clientMutationId`, queued before the write that names it (`photoMutationId`, `photoMutationIds`, `signatureMutationId`). A row that names a refused photo or signature is refused with it, and the bin removes both together.
- To tell the person what happened, use `sendWrite(steps)` from `src/field/send.ts`: `sent`, `queued` or `refused` (with the server's Arabic reason) for these steps only. Never judge by the count `flush()` returns. On `refused` keep the form and its photos open.
- A screen that must open without signal reads through `useCachedRead` (`src/field/cache.ts`: per person, dropped only on 403/404) and shows `KeptNotice`; a copy from another Cairo day is never shown as today (`src/field/views.ts`).
- UI shows optimistic state with a small clock icon until synced.

Online-only (no outbox): check-in, check-out, ping responses — they need a fresh server nonce. Show a clear Arabic error when offline.
