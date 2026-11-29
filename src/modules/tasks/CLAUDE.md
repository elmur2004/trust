# tasks — التاسكات

Spec: `docs/modules/07-tasks-daily-reports.md` ("Tasks"); plan/defaults: `docs/plans/phase-6.md` (Q1–Q5) and `docs/00-requirements.md` §5.

- Writes only in `service.ts`: `createTask`, `bulkAssign`, `updateTask`, `cancelTask` (owner/manager), `fieldTask`
  (start · complete · block · reopen — assignee only, idempotent: repeating an op is a replay), `addSelfTask`,
  `createTemplate`, `setTemplateActive`, `generateRecurring(workDate, projectId?)` (createMany skipDuplicates on the
  partial unique template/assignee/day).
- Field gate: a session of the user at the task's site on the task's day (`NOT_CHECKED_IN`). Photos are their own
  outbox items sent first; completion references them by `photoMutationIds` (409 `PHOTO_NOT_UPLOADED` until they
  arrive, then the outbox retries).
- Pure rules in `rules.ts` (transitions, recurrence, report flags). Quantities through `money.ts`
  (`qtyAboveExpected`, `itemProgressPct`), 3 dp.
- DB: tasks never deleted (CANCELLED instead); frozen once their report is ACCEPTED/REJECTED; project/creator/
  template fixed; BLOCKED ⇔ reason, DONE ⇔ completedAt.
- Reads (`repo.ts`): `fieldTasksToday`, `projectTasks`, `plannerDay`, `assignOptions`, `projectTemplates`.
- Tests: `__tests__/rules.test.ts`, `__tests__/tasks-reports.int.test.ts`, `e2e/tasks.field.mobile.spec.ts`.
