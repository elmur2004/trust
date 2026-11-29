# Advisor review (Claude Fable 5) — architecture

This review was run during planning. Every point marked ADOPTED is already reflected in
`docs/01-architecture.md`, the module specs, and `prisma/schema.prisma`.

## Adopted
- Field PWA uses versioned, idempotent REST endpoints `/api/v1/field/*` (clientMutationId + capturedAt); staff/portal use server actions. Both call the same services.
- Offline outbox (Dexie/IndexedDB) for tasks, reports, photos, stock movements. Check-in itself is online-only (server nonce).
- StockBalance projection updated in the same transaction with row locks; on-hand never negative (DB check). Over-plan movements are PENDING_APPROVAL and post only on approval. Corrections are reversals, never edits.
- ChangeOrder amends the budget and the stock plan after acceptance.
- MaterialUnitConversion (BOM in kg/m³, purchases in bags/tons/loads).
- Payroll policy = closed set of typed rule kinds (zod discriminated union), pure compute function, every payslip line references evidence. PolicyVersion snapshot per run.
- Missed pings create AttendanceException for manager review; only confirmed exceptions reach payroll.
- Authorization enforced in repositories (scoped queries) + portal-only DTOs + one portal lock guard (layout + media + chat routes).
- Backups: nightly pg_dump + restic of media volume to offsite storage, restore drill. Media served via authenticated route with nginx X-Accel-Redirect. Worker container separate with memory limits, PDF concurrency 1–2.
- timestamptz everywhere; workDate derived in Africa/Cairo; one money.ts with one rounding rule; unit prices Decimal(14,4), totals Decimal(14,2).
- Estimate kind enum (ESTIMATE/TEMPLATE); audit log written inside service transactions.
- ProjectCostEntry as the single cost source; ContractorWorkLog/ContractorPayment for labour outflow.
- Approvals: ApprovalRequest + ApprovalStep, one open request per subject (partial unique index).
- Invoice gapless numbering (Sequence table), PaymentAllocation for partial payments.
- Anti-spoofing set: nonce (90 s), accuracy ≤ 100 m, distance ≤ radius + min(accuracy, 50), freshness 30 s, 5-sample jitter check, speed > 150 km/h flag, perceptual-hash duplicate photos, getUserMedia only (no EXIF reliance), IP soft flag, 2–4 random pings/day (10 min OK, 30 min late, then missed).
- Libraries: Better Auth, pg-boss, Playwright PDF, react-hook-form + zod, TanStack Table, shadcn/Radix + DirectionProvider, next-intl (ar-EG-u-nu-latn), Recharts, Serwist + web-push + Dexie, exceljs, archiver, Leaflet/OSM, Vitest + Testcontainers + Playwright.
- Claude Code setup: subagents, skills, hooks as listed in `.claude/`.

## Adopted with a change (owner decision needed)
- **Device binding with passkey**: the owner did not pick "one phone per engineer" in the decision rounds. Implemented as: device is registered and a new device raises a FLAG for the manager (not a block). Passkey/biometric at check-in is built behind a setting `attendance.requirePasskey` (default OFF). Ask the owner before switching it on.

## Honest limit
A rooted Android phone with a mock-location app can defeat any browser check. The PWA gives deterrence + evidence for human review. Real mock-location detection comes with the native app (phase 2).
