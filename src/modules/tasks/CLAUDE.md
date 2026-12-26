# tasks — التاسكات

Spec: `docs/modules/07-tasks-daily-reports.md` ("Tasks"); plan/defaults: `docs/plans/phase-6.md` (Q1–Q5) and `docs/00-requirements.md` §5.

- Writes only in `service.ts`: `createTask`, `bulkAssign` (one transaction per pair; refused pairs come back with a
  code), `updateTask` (the whole form again, never a partial), `moveToTomorrow`, `cancelTask` (owner/manager),
  `fieldTask` (start · check · complete · block · reopen — assignee only, idempotent by `clientMutationId`),
  `addSelfTask`, `createTemplate`, `updateTemplate`, `setTemplateActive`, `generateRecurring(workDate, projectId?)`
  (createMany skipDuplicates on the partial unique template/assignee/day).
  Only people still working the site get one (`employees/present`); a fixed assignee who left, was switched off or
  can no longer take tasks counts as none, so the site's engineers get it.
- A site that is not PLANNED or ACTIVE (`rules.takesTasks`) takes no new or changed tasks; cancelling a task and
  stopping a template stay, and the project's tasks tab offers only those.
- A cancelled task cannot be updated at all (DB): every bulk `UPDATE` on `Task` excludes CANCELLED, or one row fails
  the whole statement (that broke the engineers' "today").
- Checklist: JSON `[{text, done}]` on the task, `[{text}]` on the template (copied to each day). A tick names the line
  by index **and** words (`CHECKLIST_CHANGED` when the manager removed it). Completing with open lines needs
  `openChecklistOk` (the phone warns first; a warning, not a ban). An edit keeps the tick of an unchanged line.
- A task in a written report never moves (DB). "Move to tomorrow" then copies it (`clientMutationId = move:<id>`, so a
  second tap is the same copy). A template task is also copied, and cancelled when it is in no report: freeing its
  slot would let the generator create it again.
- Notifications (`notify.ts`): assigned/moved in-app; pushed only when due today or tomorrow (else the row is written
  already "pushed"). Recurring and self-added tasks notify nobody.
- Progress per estimate line (`progress.ts`): accepted done ÷ planned, capped at 100, as the portal overall figure.
- Field gate: a session of the user at the task's site on the task's day (`NOT_CHECKED_IN`). Photos are their own
  outbox items sent first; completion references them by `photoMutationIds` (409 `PHOTO_NOT_UPLOADED` until they
  arrive, then the outbox retries).
- Pure rules in `rules.ts` (transitions, recurrence, report flags). Quantities through `money.ts`
  (`qtyAboveExpected`, `itemProgressPct`), 3 dp.
- DB: tasks never deleted (CANCELLED instead); frozen once their report is ACCEPTED/REJECTED; project/creator/
  template fixed; BLOCKED ⇔ reason, DONE ⇔ completedAt.
- Reads (`repo.ts`): `fieldTasksToday`, `projectTasks` (no `to` = everything planned ahead), `plannerDay`, `assignOptions`, `projectTemplates`.
- Tests: `__tests__/rules.test.ts`, `__tests__/tasks-reports.int.test.ts`, `__tests__/completion.int.test.ts`, `e2e/tasks.field.mobile.spec.ts`.
