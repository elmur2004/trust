# inventory — المخزن

Spec: `docs/modules/05-projects-inventory.md`; plan/defaults: `docs/plans/phase-4.md`; skill: `.claude/skills/stock-movement`.

- **Writes only through `service.ts`** (`postMovement`, `reverseMovement`, `createTransfer`, `confirmTransferIn`,
  `rejectTransferIn`, `createPurchaseRequest`, `cancelPurchaseRequest`). In-transaction primitives live in `core.ts`
  (shared with `approval.ts`, which must not import approvals/service).
- Pure rules in `ledger.ts` (type → running total, direction, reversal effect, net received). Arithmetic is in
  `src/lib/money.ts` (stock section: `overPlanQty`, `planProgress`, `outflowValue`, `valueAtAverage`,
  `nextStockValue`, `changeOrderTotals`, `bomDelta`…). decimal.js `isPositive()` is true for 0 — use `.gt(0)`.
- Lock order: referenced movements (TRANSFER_OUT before TRANSFER_IN, original before reversal) → StockBalance rows
  sorted → StockPlan rows sorted → Project FOR SHARE → Client → `nextNumber` last. READ COMMITTED only.
- DB enforces: onHand identity with the per-type totals; value ≥ 0 and 0 when empty; pending movements change only
  status/postedAt; nothing deleted; REVERSAL inserted POSTED and not of TRANSFER_IN/REVERSAL; TRANSFER_IN inserted
  pending; variance status in sync with its movement (deferred); StockPlan quantities change only via insert-only
  StockPlanRevision rows; ProjectCostEntry insert-only.
- Over plan → PENDING_APPROVAL + VarianceRequest + ApprovalRequest(STOCK_VARIANCE). Approval posts and raises the
  plan by the over quantity at posting time (409 VARIANCE_GREW if larger than requested); "return for changes" is refused.
- Reads (`repo.ts`): `storeRows` (exception-first "attention" filter), `movementHistory`, `incomingTransfers`,
  `materialOptions`, `purchaseRequests`, `inventoryOverview`. Costs only for `finance.view` (O, M, A).
- Field API: `/api/v1/field/stock/*`, `/api/v1/field/purchase-requests`, `/api/v1/field/projects/:id/{store,materials}`,
  `/api/v1/field/parties` — online-only in phase 4, idempotent by `clientMutationId` (201 / 200 on replay).
- Tests: `__tests__/ledger.test.ts` (property test), `__tests__/inventory.int.test.ts`, `e2e/projects.spec.ts`,
  `e2e/field.mobile.spec.ts`.
