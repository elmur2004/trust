# Phase 0 demo — Foundation

What you can see: sign-in (username or mobile), the three shells in Arabic RTL with an English toggle, role-based routing and project scoping, office-managed accounts (temporary password, role change that signs the user out, deactivation), the audit log, the background worker heartbeat.

## Setup (once)

1. Database on port 5433 — either `docker compose -f docker-compose.dev.yml up -d db`, or without Docker: `pnpm db:local init` (uses the installed PostgreSQL 17 binaries; data in `.data/pg`). Later: `pnpm db:local start`.
2. In `.env`: `DATABASE_URL="postgresql://trust:trust@localhost:5433/trust?schema=public"` and `TEST_DATABASE_URL="postgresql://trust:trust@localhost:5433/trust_test?schema=public"`.
3. `pnpm db:migrate && pnpm db:seed` — the seed prints the login table. Password for every demo account: `Trust@2026`.

| Username       | Mobile      | Role                                  |
| -------------- | ----------- | ------------------------------------- |
| `amr`          | 01001234567 | الأونر                                |
| `mahmoud`      | 01112345678 | المانجر                               |
| `ahmed.acc`    | 01223456789 | المحاسب                               |
| `shaimaa`      | 01012345678 | المهندس المنفذ (فيلا الشروق)          |
| `youssef`      | 01512345678 | المهندس المنفذ (شقة الزقازيق)         |
| `hassan.store` | 01098765432 | أمين المخزن                           |
| `nour`         | —           | ديزاينر                               |
| `karim.villa`  | 01287654321 | العميل (فيلا الشروق)                  |
| `mona.zag`     | 01198765432 | العميل (شقة الزقازيق)                 |
| `new.engineer` | —           | المهندس المنفذ — must change password |

## Run

4. `pnpm dev` and, in a second terminal, `pnpm worker:dev`. Open http://localhost:3000/api/health → `db: "ok"` and `workerAgeSec` under 60.

## Script

5. Open http://localhost:3000/dashboard while signed out → you land on `/login?next=/dashboard`, in Arabic, right-to-left.
6. Sign in as `amr`. The launcher opens: one icon per app; **الموارد البشرية** opens the icons under it, and the grid button at the top goes back. Open the user menu → **English**: the page flips to LTR. Switch back to **العربية**.
7. Sign out, sign in as `ahmed.acc`: the icons show finance, custody, payroll and users (client accounts only); open http://localhost:3000/audit → "مفيش صلاحية".
8. On a phone (or the browser at 390 px), sign in with the **mobile number** `01012345678`. The field app opens on "اليوم" with only **فيلا الشروق**; the bottom nav has اليوم، التاسكات، المخزن، العهدة، المزيد. Type `/dashboard` in the address bar → back to `/field`.
9. Still as the engineer, the API refuses another site's store: `GET /api/v1/field/projects/<zagazig project id>/store` → `403 {"code":"FORBIDDEN"}`; her own project returns 200.
10. Sign in as `karim.villa`: the portal shows only his project; `/field` and `/dashboard` send him back to `/portal`.
11. As `amr`, open **الإعدادات → المستخدمين**. On `new.engineer` choose **كلمة مرور مؤقتة**: the password is shown once. In a private window sign in with it → you are forced to `/change-password`; set a new one → `/field`.
12. Back as `amr`, choose **غيّر الدور** on `new.engineer`, pick أمين المخزن and type a reason. The engineer's next click lands on `/login` (all sessions revoked). Change it back.
13. Open **سجل العمليات**: sign-ins, temporary password, role changes and the password change are all there.

## Automated checks

`pnpm typecheck && pnpm lint && pnpm test && pnpm test:int && pnpm test:e2e` — all green (e2e needs the dev server and the seeded DB).
