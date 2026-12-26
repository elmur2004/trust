# settings: typed settings, the editor and the calendar

Spec: `docs/modules/11-dashboards-notifications-settings.md` (Settings). Defaults: `docs/plans/phase-9.md` (Q10–Q11).

- **`service.ts`:**
  - `SETTING_DEFAULTS` is the typed registry of every key. Reads fall back to the default, so a fresh DB works
    without a seed.
  - `getSetting` / `getSettings` read; `setSetting(tx, ctx, key, value)` writes, inside the caller's transaction,
    with `assertCan(settingActionFor(key))` and an `AuditLog` (`settings.change`, before/after).
- **Who may change a key:** `settingActionFor` in `src/lib/auth/permissions.ts`. Money keys need `settings.money`
  (owner/accountant): `estimate.defaultSupervisionPct`, the keys that change pay or a cash control
  (`attendance.travelCountsAsWork`, `attendance.travelCapMin`,
  `custody.requireReceiptPhoto`) and `finance.*`, `payroll.*`, `services.*`. Every other key
  needs `settings.manage` (owner/manager).
- **The editor** (`groups.ts` + `updateSettings`):
  - groups are `company`, `estimates`, `attendance`, `finance`, `stores`, `media` (photos, reports, chat),
    `notifications`; each field has a kind with bounds (text, textarea, int, decimal as a string, bool, `HH:MM`
    time, lines, select, range, window, payment terms totalling 100, notification defaults);
  - the input is parsed `strict()`, so unknown keys are refused;
  - every key is checked before anything is written; only values that changed are saved and audited, in one
    transaction.
  - To expose a new key, add it to `SETTING_DEFAULTS`, a group in `groups.ts`, and `settings.keys.*` in both message
    files, plus `settings.help.*` (the Arabic sentence that says what it changes). A key nothing reads does not
    belong in the registry.
  - `numbering.ts`: the read-only card of number formats with the last number used.
- **The calendar** (`calendar.ts`, `/settings/calendar`):
  - holidays are added or removed with an audit entry; the stored attendance days of that date (and, after a schedule
    save, of that schedule since the 1st of last month) are derived again (`attendance/office.rederiveStored`);
  - the DB trigger `holiday_payroll_lock` refuses any change inside an owner-approved payroll month (→ 423), and a
    duplicate date gives `HOLIDAY_EXISTS`;
  - work schedules (hours, grace, weekend days) are edited here; employees point at a schedule.
- **Reference data for new databases:** `prisma/seed-core.ts` (units, regions, default settings, schedules,
  fixed-date holidays). Both the demo seed and the production bootstrap (`scripts/ops/bootstrap.ts`) use it.
- **Tests:** `src/modules/dashboards/__tests__/phase9.int.test.ts` (permissions, bounds, audit, the frozen month).
- Work schedules are added, renamed (`createSchedule`, `saveSchedule` with `name`) and deleted (`deleteSchedule`,
  refused with `SCHEDULE_IN_USE` while anyone uses it).
