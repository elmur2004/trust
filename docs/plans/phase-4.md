# Phase 4 — Projects + inventory: plan

> Produced by the `spec-planner` agent on 2026-11-29. Defaults applied (owner to confirm, `docs/00-requirements.md` §5 "Phase 4 decisions").

## Gaps

1. `Project.lat/lng` were NOT NULL but projects start from an estimate → nullable, ACTIVE needs a geofence.
2. One accepted version could create two projects → partial unique on `acceptedVersionId`.
3. `StockBalance` lacked totals for returns to supplier, transfers out, write-offs, adjustments; nothing tied `onHand` to them.
4. `StockPlan` kept no history → insert-only `StockPlanRevision`; `plannedUnitCost` for over-cost.
5. A rejected reversal / TRANSFER_IN used up the movement's only slot; reversing a posted TRANSFER_IN stranded the OUT.
6. Supplier bills cannot attach to frozen posted movements → phase 7 (finance).
7. Change orders lacked decision provenance and a freeze.
8. Contractor assignment basis free text; contractor payments not voidable.
9. `ProjectCostEntry` not immutable.
10. Missing permissions: change orders, purchase requests, contractor assignment/payment, members.
11. Receipt photo/signature need the media pipeline (phase 6); offline outbox is phase 5.

## Defaults (owner to confirm)

| #   | Topic                | Default                                                                                                                                                                        |
| --- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Q1  | Codes                | `PRJ-<year>-NNNN`; change orders `<project>-CO-NN`                                                                                                                             |
| Q2  | Who creates projects | owner/manager, from an ACCEPTED version (plan + milestones) or manually (plan linked later)                                                                                    |
| Q3  | Milestones           | copied from the version's payment terms (`splitByPercents`), no due dates yet                                                                                                  |
| Q4  | Geofence             | radius default `attendance.radiusDefaultM` (100), 20–1000 m                                                                                                                    |
| Q5  | Status               | PLANNED → ACTIVE needs geofence + a site engineer (client → EXECUTION); ACTIVE ⇄ ON_HOLD; HANDED_OVER (client → HANDOVER) allows only outgoing movements + adjust; CLOSED none |
| Q6  | Change orders        | manager drafts (catalog-priced, BOM snapshot), submit → PENDING_CLIENT, staff record the client's decision; APPROVED applies plan deltas; portal decision in phase 7           |
| Q7  | Purchase requests    | engineer/storekeeper ask; over-remaining lines need a reason; manager approves; approval does not change the plan                                                              |
| Q8  | Supplier invoices    | phase 7; phase 4 keeps the receipt unit cost                                                                                                                                   |
| Q9  | Field in phase 4     | online-only endpoints for receipt/issue/return/return to supplier/write-off/confirm incoming transfer/purchase request; transfers + adjustments staff-only                     |
| Q10 | Receipt photo        | setting `inventory.requireReceiptPhoto` false until phase 6                                                                                                                    |
| Q11 | Net received         | RECEIPT + TRANSFER_IN − RETURN_TO_SUPPLIER (plan check); client-supplied materials stay in the plan at cost 0                                                                  |
| Q12 | Movement             | one material per movement                                                                                                                                                      |

## Lock order (stock)

Referenced movements (OUT before IN, original before reversal) → StockBalance rows sorted by (storeId, materialId) → StockPlan rows sorted by materialId → Project → Client → `nextNumber` last. READ COMMITTED only.

## Tests first

Ledger property test (balance == Σ signed posted qty, never < 0) unit + DB; two concurrent receipts over plan → exactly one posts; transfer IN only on confirm, reject IN reverses OUT; change order updates the plan; idempotent `clientMutationId`; create from estimate (plan = BOM roll-up, milestones Σ = total, second create 409); variance approve/reject; reversal; cost entries immutable; authz; status/stage; e2e create project + field receipt over plan → approval.

## Demo

See `docs/demos/phase-4.md`.
