# projects — المشاريع

Spec: `docs/modules/05-projects-inventory.md`; plan/defaults: `docs/plans/phase-4.md`.

- `service.ts`: `createProject` (from an ACCEPTED version: StockPlan rows at 0/0 + INITIAL revisions from the BOM
  roll-up, milestones from payment terms; or manual), `updateProject` (geofence nullable while PLANNED),
  `setProjectStatus` (rules in pure `status.ts`; ACTIVE → client EXECUTION, HANDED_OVER → HANDOVER via
  crm `advanceStageInTx`), `addMember` / `removeMember`, `linkPlanFromVersion`.
- `membership.ts` `syncClientMembership(tx, clientId)`: the client's portal account is a CLIENT member of all their
  projects that are not cancelled. Called by `createProject` and by `users/service` (create, re-activate).
- `cancelProject` (project.manage, reason): PLANNED only; refused with invoices, stock, pending movements / purchase
  requests / custody spends or cost. Removes uninvoiced milestones, cancels open change orders, removes CLIENT and
  SITE_ENGINEER members. `setProjectStatus` never cancels. Lists hide CANCELLED unless filtered; the reason is read
  from the audit row `project.cancel`.
- `change-orders.ts`: draft → PENDING_CLIENT → APPROVED/REJECTED (staff record), withdraw, cancel; approval writes
  CHANGE_ORDER plan revisions (clamped at zero). Totals via `changeOrderTotals` (DB CHECK on the formula).
- Change-order notices: submit → client (not while locked) + `change_order` chat card; decision → owner and manager
  (creator too when refused); withdraw → creator. Draft lines are editable (quantity, price).
- Geofence picker: pure rules in `geofence.ts`; `components/geofence-picker.tsx` (search via `POST /api/geo`, slider,
  typed values) and `geofence-map.tsx` (follows the pin).
- Work per contractor: `projectContractors().work` from `ContractorWorkLog`; a value (qty × rate) only when all of
  that contractor's assignments are PER_UNIT at one rate and all lines share a unit. Never pays anything.
- Retention (`ContractorAssignment.retentionPct`, PER_UNIT): `heldBack` in money.ts; due = value − held − paid, for
  display only. Known when all of the contractor's assignments here agree on one percent; released when the last ends.
- A non-cash contractor payment needs a RECEIPT upload of the payer (one receipt, one live payment).
- `contractors.ts`: assignments; payments post LABOR cost; a void posts the cancelling entry (`reversesEntryId`).
- Reads: `repo.ts` (scoped project list/header/options), `work-repo.ts` (change orders, contractors; prices need
  `finance.view`), `cached.ts` (per-request memo for layout + pages).
- Permissions: project.manage, project.members, changeOrder.manage (O, M); contractor.assign (O, M); contractor.pay (O, A).
