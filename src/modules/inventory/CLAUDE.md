# inventory — المخزن

Spec: `docs/modules/05-projects-inventory.md`; plan/defaults: `docs/plans/phase-4.md`; skill: `.claude/skills/stock-movement`.

- **Writes only through `service.ts`** (`postMovement`, `reverseMovement`, `createTransfer`, `confirmTransferIn`,
  `rejectTransferIn`, `createPurchaseRequest`, `resubmitPurchaseRequest`, `cancelPurchaseRequest`). In-transaction primitives live in `core.ts`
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
  plan by the over quantity at posting time (409 VARIANCE_GREW if larger than requested). The handler says
  `returnable: false`, so the inbox offers approve or reject only.
- **Proof** (`evidenceFor` in `service.ts`): RECEIPT (setting `inventory.requireReceiptPhoto`) and WRITE_OFF (always)
  take a photo (`photoAssetId` from the office's FileUpload, or `photoMutationId` of one the phone queued) or
  `noPhotoReason` ≥ 3, which is appended to the movement's `reason`. RECEIPT and ISSUE by SITE_ENGINEER/STOREKEEPER
  need a signature (`inventory.requireSignature`). One asset, one movement: own upload, same project, unlinked.
  The photo links through `MediaAsset.stockMovementId`, the signature through `StockMovement.signatureAssetId`.
  Stock evidence is uploaded with kind RECEIPT so it never reaches the client gallery.
- **Transfers** are idempotent by `clientMutationId` (on the TRANSFER_OUT row); the same person repeating a confirm
  or a refusal gets the current status (found through the audit log).
- **Purchase requests**: the header is frozen by the database even while PENDING. "Return" keeps the request PENDING
  with `decisionNote` and no open approval (`returned` in the DTO); `resubmitPurchaseRequest` cancels it and creates
  the corrected one. `complete`, `received` and `remaining` are derived from POSTED, unreversed receipts that name
  the request. Count "waiting for the manager" from open ApprovalRequests or `returned === false`.
- Reads (`repo.ts`): `storeRows` (exception-first "attention" filter), `movementHistory` (adds `photoIds`,
  `signatureId`, `variance.note`), `incomingTransfers`, `materialOptions` (no query: plan + what the store holds,
  uncapped, with `onHand`; query: catalog search, 50), `purchaseRequests` (per line `materialId`, `unitId`,
  `received`, `remaining`; `mine`, `returned`, `complete`), `inventoryOverview`. Costs only for `finance.view`.
- Field API: `/api/v1/field/stock/{movements,plan-check,transfers,transfers/:id/confirm|reject}`,
  `/api/v1/field/purchase-requests[/:id[/cancel]]`, `/api/v1/field/projects/:id/{store,materials}`,
  `/api/v1/field/parties`. `store` returns everything the phone keeps for no signal.
- Field UI: `components/field-store.tsx` (sections `?tab=store|requests|movements`, `?project=`), `field-sheets.tsx`,
  `field-records.tsx`, `photo-proof.tsx`. Writes go through `src/field/send.ts` (`sendOrQueue`: at once, else the
  outbox, never overtaking queued work); reads through `src/field/cache.ts` (Dexie v2).
- **Office store tab** (`components/store-tab.tsx`): a material's name opens `?material=` (chip to remove it); history
  shows reasons, the manager's note and photo/signature thumbnails (`proof-thumbs.tsx`); requests show received of
  requested, with receive, withdraw and edit-and-resend; `?tab=requests|movements|incoming` scrolls to that part.
  Pickers are `material-picker.tsx` (Combobox); `transfer-dialog.tsx` lists only what the source holds (`holdings.ts`).
- **/inventory** (O, M, SK): `components/overview.tsx` + `overview.ts` (reads and counts), `?tab=stores|requests|
transfers|variances` and `?status=`. Links go through `links.ts` `siteStoreHref`: a storekeeper is never sent to
  `/projects/…`. The `movements` and `incoming` tab names from notifications map to variances and transfers.
- A storekeeper sees every request of a site in the field store ("طلبات الموقع"); edit and withdraw only their own there.
- Tests: `__tests__/ledger.test.ts` (property test), `inventory.int.test.ts` (ledger; turns the proof settings off),
  `field-stock.int.test.ts`,
  `overview.int.test.ts`, `office-screens.test.tsx`, `src/field/outbox/__tests__/send.test.ts`, `e2e/projects.spec.ts`,
  `e2e/field.mobile.spec.ts`.
- **Supplier bills** live in `bills/` (its own CLAUDE.md). `core.assertReceiptNotBilled` refuses to reverse a billed
  receipt and `movementHistory` rows carry `bill` (finance.view only). A balance's `value` also moves with bills.
- **`valuation.ts`** replays one store's posted, non-reversed movements (`core.ledgerRows`) at the moving average with
  the live bills' prices. Bills, voids, reversals and the worth of goods out with workers (`costBasis`) all read it.
