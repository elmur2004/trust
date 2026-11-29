# projects — المشاريع

Spec: `docs/modules/05-projects-inventory.md`; plan/defaults: `docs/plans/phase-4.md`.

- `service.ts`: `createProject` (from an ACCEPTED version: StockPlan rows at 0/0 + INITIAL revisions from the BOM
  roll-up, milestones from payment terms; or manual), `updateProject` (geofence nullable while PLANNED),
  `setProjectStatus` (rules in pure `status.ts`; ACTIVE → client EXECUTION, HANDED_OVER → HANDOVER via
  crm `advanceStageInTx`), `addMember` / `removeMember`, `linkPlanFromVersion`.
- `change-orders.ts`: draft → PENDING_CLIENT → APPROVED/REJECTED (staff record), withdraw, cancel; approval writes
  CHANGE_ORDER plan revisions (clamped at zero). Totals via `changeOrderTotals` (DB CHECK on the formula).
- `contractors.ts`: assignments; payments post LABOR cost; a void posts the cancelling entry (`reversesEntryId`).
- Reads: `repo.ts` (scoped project list/header/options), `work-repo.ts` (change orders, contractors; prices need
  `finance.view`), `cached.ts` (per-request memo for layout + pages).
- Permissions: project.manage, project.members, changeOrder.manage (O, M); contractor.assign (O, M); contractor.pay (O, A).
