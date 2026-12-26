# M14 — Dashboards, approvals inbox, notifications, settings, audit

## Dashboards (exception-first, see design/DESIGN_SYSTEM.md)

**Owner** (`/dashboard`)

- KPI strip: active projects · collected this month · spent this month · outstanding receivables · estimates pipeline value · attendance exceptions today.
- Hero gold card: overall cash position (collected − spent) with month delta.
- Projects at risk table: negative position, over-plan variances, overdue invoices, silent sites (no morning status), behind schedule.
- Charts: collected vs spent (12 months, ink vs gold), estimates sent vs accepted, stock variance by project (striped plan vs actual).
- "Needs your decision": payroll awaiting owner, large variances.

**Manager** (`/dashboard` for MANAGER)

- Unified **approvals inbox** with counts per type: estimates for review, over-plan variances, client photo publishing, daily reports to review, custody (view), change orders, new-device flags, attendance exceptions, overtime requests.
- Today board: sites running / reason / silent (from the morning window), engineers checked in, pings missed.
- Overdue client next actions.

**Accountant**

- Payments due this week, overdue invoices, lock suggestions, custody pending, contractor payments due, payroll run status and deadline.

**Rules for the boards** (defaults, owner to confirm)

- Every number on a board equals the count of the list it links to; a kind with nothing waiting is not listed.
- The approvals inbox shows what the user can decide, oldest first. Suggested photos, change orders awaiting the client
  and new phones have their own tabs that link to where each is decided; reports, custody, exceptions, overtime and
  visits are linked below with their counts.
- Stock plan vs actual is valued at the plan's unit cost, against the estimate plus change orders (an approved over-plan
  quantity still shows as over); materials without a cost are left out of the bar.
- "Estimates sent vs accepted" counts an estimate once per month, with its newest version's total.

**Designer (field Today):** coming visits, and links to visits, payslip and notifications.

**Engineer (field Today)**

- Check-in card → tasks → report → store shortcuts → custody balance → payslip (in dispute window).

## Notifications

- Channels: in-app bell (`Notification` table) + web push (`PushSubscription`, VAPID, `web-push`). WhatsApp provider interface for phase 2.
- Events: approval requested/decided, task assigned, ping, morning reminder 06:55, report reviewed, payment recorded, lock suggestion, portal locked/unlocked, chat message, payroll stage reached, dispute opened/resolved.
- User notification preferences per event type (except mandatory: pings, approvals).
- Delivery via the worker (pg-boss); failed push subscriptions are pruned.

## Settings

Company profile (name, logo, address, tax no.), regions, units, services price list, default supervision %, estimate validity days, PDF templates choice and terms text, attendance settings (M6), payroll policy editor (creates a new PolicyVersion), working calendar (weekends, holidays), numbering formats, lock rules, notification defaults, users and roles.

## Audit

`AuditLog(actorId, action, entityType, entityId, before, after, ip, at)` written inside service transactions. Viewer with filters for OWNER/MANAGER.

## Global

- Ctrl+K command palette: jump to client/project/estimate/material, quick actions.
- Global search across clients, projects, estimates, items.
- All tables export to XLSX.

## Decided defaults (go-live, pending the owner's confirmation)

- Excel export uses the list's own permission and filters, at most 5000 rows with a visible note; the audit export
  leaves out the before/after details.
- Notification defaults per group are set by the office and apply only while a person has not chosen.
- Technical attendance keys (rejected attempts, challenges per minute, duplicate-photo limits) are editable too;
  `payroll.daysPerMonth` was removed because the payroll policy version holds it.
