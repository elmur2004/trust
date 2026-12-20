---
name: stock-movement
description: How to post, approve, reject and reverse site stock movements (receipt, issue, return, transfer, write-off, adjust) against the estimate stock plan. Use when touching inventory, purchasing or anything that changes stock.
---

Single entry point: `inventory/service.postMovement(ctx, input)`. Never write `StockMovement` or `StockBalance` elsewhere.

Inside one `prisma.$transaction`:

1. Idempotency: if `clientMutationId` exists, return the existing movement.
2. Convert qty to base unit via `MaterialUnitConversion` (error if no path).
3. Lock the balance: `SELECT * FROM "StockBalance" WHERE "storeId"=$1 AND "materialId"=$2 FOR UPDATE` (create the row first with `INSERT … ON CONFLICT DO NOTHING`).
4. Decide status:
   - Outgoing types (ISSUE, RETURN_TO_SUPPLIER, TRANSFER_OUT, WRITE_OFF, ADJUST_OUT): reject if `onHand < qtyBase` (`Conflict` "الكمية في المخزن أقل من المطلوب").
   - RECEIPT / TRANSFER_IN (on confirm): net received (`receivedTotal + transferredInTotal − returnedToSupplierTotal`) + qtyBase over `StockPlan.revisedQty` (or no plan row) → `PENDING_APPROVAL` + `VarianceRequest` (reason mandatory) + `ApprovalRequest(STOCK_VARIANCE)`; else `POSTED`.
5. If POSTED: update `onHand` and the matching total; write `ProjectCostEntry(source=STOCK)` when there is a cost; `AuditLog`.
6. Return the movement + new balance.

Approve variance: re-lock the balance, post the movement, raise the plan by inserting a `StockPlanRevision(VARIANCE)` with the over quantity recomputed at posting time (never update StockPlan quantities directly — a trigger applies revisions), refuse if it grew past the requested one. Reject: movement `REJECTED`, nothing posted (a rejected TRANSFER_IN reverses its TRANSFER_OUT).

Stock value: `StockBalance.value` is a moving average. `core.movementValue` decides every value under the balance lock:

- Outflows take `value × qty / onHand` (all of it when the store empties) and that is their `totalCost`.
- A worker return comes back at what it left for: its share of what is out with workers (`money.workerReturnValue` over Σ issues − Σ returns, from `core.costBasis`), never at an average that is 0 because the store emptied. With nothing recorded as out it falls back to the store average, then to what the receipts cost.
- A count adjustment in comes at the average; into an empty store, at the weighted cost of the costed receipts.
- Receipts and transfers in carry their own cost (null = uncosted, counted at 0).
- The cost shown on a variance request (`core.overCostOf`) is the over quantity's share of the delivery's own cost; the estimate's unit cost is used only for a delivery without a cost.
- The planned unit cost of a material (`money.bomUnitCosts`) averages only the lines where the company buys it; a material the client supplies everywhere is planned at 0.

Project cost entries only for RECEIPT/TRANSFER_IN (+) and RETURN_TO_SUPPLIER/TRANSFER_OUT (−); reversals negate. The store tab measures variance against the plan before approved VARIANCE revisions (`repo.storeRows`), so an approved overrun stays visible; "remaining" still uses the revised plan.

Transfer: create TRANSFER_OUT (posted) and TRANSFER_IN (pending until the receiving engineer confirms), linked by `counterpartMovementId`.

Reverse: create a `REVERSAL` movement with `reversesMovementId`, opposite effect, negative cost entry. Never update or delete a posted movement.

Tests to keep green: property test (balance == Σ signed posted), concurrency (two receipts racing the plan), negative-stock rejection, transfer pair, idempotent replay.
