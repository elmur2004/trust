# 03 — Screen inventory by role

## Staff desktop `(staff)`

| Route                                                                                                                     | Screen                                                                                                    | Roles                       |
| ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------- |
| `/home`, `/home/[app]`                                                                                                    | First screen after signing in: one icon per app; opening one shows the icons of its pages                 | O, M, A                     |
| `/dashboard`                                                                                                              | Owner / manager / accountant dashboard (role-aware)                                                       | O, M, A                     |
| `/approvals`                                                                                                              | Unified approvals inbox (exception-first)                                                                 | O, M (+A for finance types) |
| `/clients`, `/clients/[id]`                                                                                               | Pipeline Kanban + table, client profile & timeline                                                        | O, M (A view)               |
| `/visits`                                                                                                                 | Site visits calendar                                                                                      | O, M                        |
| `/quotations`, `/quotations/[id]`                                                                                         | Quotations list & editor                                                                                  | O, M, A                     |
| `/estimates`, `/estimates/[id]/v/[n]`                                                                                     | Estimates list, keyboard grid editor, versions, PDF picker                                                | O, M (A view)               |
| `/estimates/[id]/v/[n]/(takeoff                                                                                           | purchases                                                                                                 | compare)`                   | Rooms and measured lines, what the client bought, versions compared | O, M (A view) |
| `/estimates/import`                                                                                                       | An Excel estimate → template or estimate                                                                  | O, M                        |
| `/estimates/templates`                                                                                                    | Templates                                                                                                 | O, M                        |
| `/catalog/items`, `/catalog/materials`, `/catalog/labor`, `/catalog/contractors`, `/catalog/suppliers`, `/catalog/import` | Catalog & pricing                                                                                         | O, M (A view)               |
| `/projects`, `/projects/[id]/(overview                                                                                    | estimate                                                                                                  | store                       | tasks                                                               | reports       | gallery | chat | finance | team)` | Project workspace | O, M, A |
| `/inventory`                                                                                                              | All stores, variances, transfers, purchase requests                                                       | O, M, Storekeeper           |
| `/attendance`                                                                                                             | Today board, exceptions queue (map + photos), fingerprint import, monthly sheet                           | O, M, A                     |
| `/tasks`                                                                                                                  | Assign/plan tasks across sites, templates                                                                 | O, M                        |
| `/reports`                                                                                                                | Daily reports review (nightly)                                                                            | O, M                        |
| `/payroll`, `/payroll/[runId]`                                                                                            | Runs, exception-first review, disputes, payslips                                                          | O, M, A                     |
| `/custody`                                                                                                                | Custody accounts and settlement                                                                           | O, A (M view)               |
| `/finance`                                                                                                                | Invoices, payments, allocations, cash positions, lock suggestions, contractor payments                    | O, A (M view)               |
| `/hr/employees`                                                                                                           | Employees, salary history, schedules, leaves                                                              | O, M, A                     |
| `/settings/*`                                                                                                             | Company, regions, units, services, estimate, attendance, payroll policy, lock rules, notifications, users | O, M, A (money)             |
| `/settings/users`                                                                                                         | Users: create, role change (revokes sessions), temporary password, deactivate                             | O, M (A: client accounts)   |
| `/audit`                                                                                                                  | Audit log                                                                                                 | O, M                        |

> The permission matrix (`src/lib/auth/permissions.ts`, mirrored in `docs/modules/01-auth-roles.md`) wins over this table when they disagree.
> Shared auth pages: `/login` (username or phone), `/change-password` (forced after a temporary password), `/no-access`.

## Field PWA `(field)` — `/field`

`/field` Today (morning status, check-in/out, tasks, report) · `/field/tasks` · `/field/store` (استلام، صرف، مرتجع، تالف، تحويل) · `/field/custody` · `/field/report` · `/field/more` (payslip, notifications, permissions check, outbox) · `/field/onboarding`. STOREKEEPER and DESIGNER also use the field shell (decisions 2026-11-28).

## Client portal `(portal)` — `/portal`

`/portal` (project picker if many) · `/portal/[projectId]` home (progress hero, today feed, next payment) · `/gallery` · `/chat` · `/invoices` · `/estimate` (client view + change orders). Locked state replaces all pages with the invoice card.
