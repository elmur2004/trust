# crm — متابعة العملاء

Spec: `docs/modules/04-quotations-crm.md`; plan/defaults: `docs/plans/phase-3.md`.

- Stages and rules are pure in `stage.ts`: events only move forward and never out of LOST (`canAutoAdvance`); manual moves
  (`canManualMove`) allow LEAD…CONTRACT both ways, LOST needs a reason, EXECUTION/HANDOVER are project-driven.
- **`advanceStageInTx(tx, {clientId, to, event, …})`** is the only way other modules move a client (visits, quotations,
  estimates, projects). It locks only the Client row `FOR NO KEY UPDATE`; callers lock their own document first
  (document → Client). It writes `ClientStageChange` (stats) and a `ClientActivity` (timeline).
- `clientEvent(tx, …)` appends to the timeline. Every write: `client.manage` (O, M), audited where sensitive.
- Client codes `CL-<year>-NNNN` via `nextNumber` (seed bumps the sequence past existing codes).
- Reads in `repo.ts` (`client.view` O, M, A): board, table, profile, visits, staff options, `pipelineStats` (entries per
  Cairo month from `ClientStageChange`, conversion = next stage entries / this stage entries), overdue next actions.
- Tests: `__tests__/stage.test.ts`, `__tests__/crm.int.test.ts` (also covers quotations and invoices), `e2e/crm.spec.ts`.
