# M7 — Tasks and daily reports (التاسكات والديلي ريبورت)

## Tasks

- The manager (or area engineer) assigns tasks per project per day, optionally per contractor, optionally linked to estimate lines (to show client progress per item).
- Task: title, description, project, assignee, date, priority, linked estimate line(s), expected quantity (optional, e.g. "محارة 40 م²"), checklist, status `TODO → IN_PROGRESS → DONE | BLOCKED (reason)`.
- Recurring templates (e.g. "تنظيف الموقع" daily), editable; a change applies to tasks created afterwards.
- A task with open checklist lines can be finished only after the engineer confirms (a warning, not a refusal).
- An unfinished task can be moved to tomorrow; one already in a daily report stays there and tomorrow gets a copy.
- A project that is not planned or running takes no new or changed tasks; cancelling and stopping a recurring task stay.
- Tasks are visible on the field app only after check-in.
- Completing a task requires at least one photo (configurable per task) and optional done quantity → feeds `ContractorWorkLog` and item progress %.

## Daily report

- Generated at check-out: completed tasks (with photos), blocked tasks (reasons), done quantities, materials issued today (from the ledger), workers on site count, notes, problems, tomorrow's needs (purchase requests).
- Statuses: `SUBMITTED`, `INCOMPLETE` (submitted with reason "مالحقتش عشان…"), `MISSING` (no report for a worked day, created by nightly job), then reviewed → `ACCEPTED` / `REJECTED` (comment required, e.g. "السباكة مش خلصانة في الصورة").
- A report is late by its first sending; editing it afterwards never makes it late.
- Review screen (nightly, exception-first): reports with blocked tasks, incomplete, flagged attendance, or photos inconsistent with claimed quantities come first. Bulk-accept the rest.
- Accepted reports feed client progress ("النهارده حصل إيه") in client-friendly wording (task titles can have a client-facing label).

## Month report per engineer

Days worked · on-time days · late days · absences · reports submitted / accepted / rejected / missing · pings OK / late / missed · confirmed exceptions. This is the evidence base for payroll lines.

## Acceptance

- A worked day without a report becomes `MISSING` at 02:00 Cairo time.
- Payroll's MISSING_REPORT rule reads only MISSING and REJECTED reports (configurable), each payslip line links to the report id.
