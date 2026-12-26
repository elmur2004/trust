# M0 — Auth, roles, permissions

## Goal

Every request knows who the user is, their role, and which projects they belong to. One permission matrix decides everything; no role checks scattered in components.

## Rules

- Login: username or phone + password for staff and clients. Accounts are created by OWNER/MANAGER (staff) or ACCOUNTANT/MANAGER (clients). No self-signup.
- Password reset is done by an admin (generates a one-time password, forced change on next login). Phase 2: OTP.
- Sessions: HTTP-only cookie, 30-day sliding for field engineers (they must not log in every morning), 12-hour for staff desktop, revocable from the user screen.
- Device registration: on first check-in the engineer's device gets a `deviceId` (random UUID kept in IndexedDB + cookie). Attendance records it; a new device triggers a flag (not a block) so the manager sees it.
- Roles: `OWNER, MANAGER, ACCOUNTANT, SITE_ENGINEER, STOREKEEPER, DESIGNER, CLIENT`. A user has exactly one role.
- Scope: `SITE_ENGINEER` and `CLIENT` see only projects where they are a `ProjectMember`. Others see all.

## Permission matrix (summary — the code lives in `src/lib/auth/permissions.ts`)

| Action                                                              | OWNER     | MANAGER          | ACCOUNTANT     | SITE_ENG         | STOREKEEPER | CLIENT            |
| ------------------------------------------------------------------- | --------- | ---------------- | -------------- | ---------------- | ----------- | ----------------- |
| Catalog & prices edit                                               | ✓         | ✓                | –              | –                | –           | –                 |
| Estimate create/edit                                                | ✓         | ✓                | view           | –                | –           | –                 |
| Estimate send/approve                                               | ✓         | ✓                | –              | –                | –           | accept/reject own |
| Quotations                                                          | ✓         | ✓                | ✓              | –                | –           | view own          |
| Clients/pipeline                                                    | ✓         | ✓                | view           | –                | –           | –                 |
| Project create/assign                                               | ✓         | ✓                | –              | –                | –           | –                 |
| Stock movements                                                     | ✓         | ✓                | view           | own sites        | ✓           | –                 |
| Approve over-plan                                                   | ✓         | ✓                | –              | –                | –           | –                 |
| Transfers between stores (phase 4)                                  | ✓         | ✓                | –              | –                | ✓           | –                 |
| Site team (phase 4)                                                 | ✓         | ✓                | –              | –                | –           | –                 |
| Change orders (phase 4)                                             | ✓         | ✓                | view           | –                | –           | –                 |
| Purchase request (phase 4)                                          | ✓         | ✓                | –              | own sites        | ✓           | –                 |
| Approve purchase request (phase 4)                                  | ✓         | ✓                | –              | –                | –           | –                 |
| Assign contractors (phase 4)                                        | ✓         | ✓                | –              | –                | –           | –                 |
| Contractor payments (phase 4)                                       | ✓         | –                | ✓              | –                | –           | –                 |
| Check-in/out                                                        | –         | –                | –              | ✓                | ✓           | –                 |
| Morning site status (phase 5)                                       | –         | –                | –              | own sites        | own sites   | –                 |
| Attendance board, exceptions, fingerprint import (phase 5)          | ✓         | ✓                | ✓              | –                | –           | –                 |
| Close a session, devices, leave records (phase 5)                   | ✓         | ✓                | ✓              | –                | –           | –                 |
| Upload site photos (phase 5)                                        | ✓         | ✓                | ✓              | own sites        | own sites   | –                 |
| Tasks of a site (phase 6)                                           | ✓         | ✓                | view           | own tasks        | own tasks   | –                 |
| Add a task for yourself (phase 6)                                   | –         | –                | –              | own sites        | own sites   | –                 |
| Daily reports — view (phase 6)                                      | ✓         | ✓                | ✓              | own              | –           | –                 |
| Download photos ZIP (phase 6)                                       | ✓         | ✓                | –              | –                | –           | approved, own     |
| Assign tasks                                                        | ✓         | ✓                | –              | –                | –           | –                 |
| Review daily reports                                                | ✓         | ✓                | –              | –                | –           | –                 |
| Approve photos for client                                           | ✓         | ✓                | –              | –                | –           | –                 |
| Payments, invoices, lock                                            | ✓         | view             | ✓              | –                | –           | view own invoices |
| Custody settle                                                      | ✓         | view             | ✓              | own spends       | –           | –                 |
| Payroll prepare                                                     | ✓         | –                | ✓              | –                | –           | –                 |
| Payroll approve                                                     | final     | review           | –              | view own payslip | view own    | –                 |
| Payroll runs and payslips — view (phase 8)                          | ✓         | ✓                | ✓              | –                | –           | –                 |
| Payroll policy (phase 8, each save is a new version)                | ✓         | –                | –              | –                | –           | –                 |
| Dispute a payslip line (phase 8, own payslip, dispute window)       | –         | own              | own            | own              | own         | –                 |
| Employee files, salary history, bank details (phase 8)              | ✓         | view             | ✓              | –                | –           | –                 |
| Overtime — record / approve (phase 8)                               | ✓ / ✓     | ✓ / ✓            | ✓ / –          | –                | –           | –                 |
| My site visits — address, outcome, photos (completion)              | –         | –                | –              | own (+ designer) | –           | –                 |
| Attach a photo or document in the client chat (completion)          | ✓         | ✓                | ✓              | own sites        | –           | own project       |
| Settings & policy                                                   | ✓         | ✓ (except money) | money settings | –                | –           | –                 |
| Audit log                                                           | ✓         | ✓                | –              | –                | –           | –                 |
| Dashboards — owner board / manager board / accounts board (phase 9) | ✓ / ✓ / ✓ | – / ✓ / –        | – / – / ✓      | –                | –           | –                 |

> Full action list as data: `src/lib/auth/permissions.expected.ts` (table-driven test). Phase 0 decisions (STOREKEEPER unscoped, DESIGNER in the field app, account-management escalation, session lengths, phone login): `docs/00-requirements.md` §5.

## Implementation notes

- `can(user, action, resource?)` returns boolean; `assertCan` throws a typed `ForbiddenError`. Every server action and route handler calls it first.
- Prisma queries for scoped roles always go through `scopedProjectWhere(user)`.
- Write an `AuditLog` row for: login, role change, price change, estimate send, approvals, stock adjustments, payroll lock, portal lock/unlock, custody settle.

## Acceptance

- An engineer requesting another project's store via URL gets 403.
- A client cannot see internal chat, internal photos, costs or margins in any API response (test the serializers, not just the UI).
- Changing a role revokes existing sessions, and the person leaves the running sites they were on in the old role (engineer, storekeeper). It is refused while they are the only engineer of an active site.

The language chosen on any device is saved on the account and applied at the next sign-in. Editing a user's name,
username or phone keeps their sessions.
