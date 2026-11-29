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
