# crm — متابعة العملاء

Spec: `docs/modules/04-quotations-crm.md`; plan/defaults: `docs/plans/phase-3.md`.

- Stages and rules are pure in `stage.ts`: events only move forward and never out of LOST (`canAutoAdvance`); manual moves
  (`canManualMove`) allow LEAD…CONTRACT both ways, LOST needs a reason, EXECUTION/HANDOVER are project-driven. One
  exception: a LOST client whose project is running (ACTIVE, ON_HOLD) goes back to EXECUTION, handed over (HANDED_OVER,
  CLOSED) to HANDOVER (`projectStageOf`).
- **`advanceStageInTx(tx, {clientId, to, event, …})`** is the only way other modules move a client (visits, quotations,
  estimates, projects). It locks only the Client row `FOR NO KEY UPDATE`; callers lock their own document first
  (document → Client). It writes `ClientStageChange` (stats) and a `ClientActivity` (timeline).
- `clientEvent(tx, …)` appends to the timeline (also called by quotations, estimates, projects and finance, inside their
  transactions). `timeline.ts` turns a row into words and a link: a new event type goes into `EVENT_TYPES` with a
  `crm.activity.<type>` message, a new stage event code into `EVENTS` with `crm.events.<code>`. Put the id of what it
  is about in `data` (`quotationId`, `estimateId`, `invoiceId`, `projectId`, `visitId`).
- Writes: `client.manage` (O, M), audited where sensitive. Client codes `CL-<year>-NNNN` via `nextNumber`.
- **Visits**: scheduling with the same `id` edits (timeline `visit_changed`; old and new person told; also on cancel;
  nothing changed = nothing written). `completeVisit` also for the assigned engineer/designer (`visit.viewOwn`), the
  same outcome twice is a replay. The pin is `lat`/`lng`, read from a pasted link or coordinates (`place`).
  **Notes for whoever goes** have no column: they live in the `data.notes` of the visit's timeline entries, newest wins
  (`visit-text.ts visitNotes`). Notification url `/clients/<id>?visit=<id>` (field roles are mapped to
  `/field/visits/<id>` by `notifications/links.ts`).
- Phone: `/field/visits[/id]` (`components/field-visits.tsx`), `GET /api/v1/field/visits`, `POST …/:visitId`; photos
  through `/api/media/upload` with `siteVisitId`, all via the outbox. `myVisits` returns the client's name and mobile
  only, never anything else of the card.
- Reads in `repo.ts` (`client.view` O, M, A): board, table (Arabic-tolerant search via `idsMatching`), profile (files,
  payments and totals only with `finance.view`), `visitsWeek` (Saturday–Friday + every past open visit), staff options,
  `pipelineStats`, overdue next actions.
- Client files: `MediaAsset.clientId`, uploaded with `FileUpload`. They cannot be hidden (the DB keeps client files
  INTERNAL).
- Tests: `__tests__/{stage,timeline}.test.ts`, `__tests__/{crm,completion}.int.test.ts`, `e2e/crm.spec.ts`.
- Edit forms keep the current visitor, owner and region as an option even when no longer offered
  (`components/keep-current.ts`).
