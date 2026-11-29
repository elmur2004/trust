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

Stock value: `StockBalance.value` is a moving average. Outflows take `value × qty / onHand` (all of it when the store empties) and that is their `totalCost`; worker returns and count adjustments come back at the average; receipts carry their own cost. Project cost entries only for RECEIPT/TRANSFER_IN (+) and RETURN_TO_SUPPLIER/TRANSFER_OUT (−); reversals negate.

Transfer: create TRANSFER_OUT (posted) and TRANSFER_IN (pending until the receiving engineer confirms), linked by `counterpartMovementId`.

Reverse: create a `REVERSAL` movement with `reversesMovementId`, opposite effect, negative cost entry. Never update or delete a posted movement.

Tests to keep green: property test (balance == Σ signed posted), concurrency (two receipts racing the plan), negative-stock rejection, transfer pair, idempotent replay.
