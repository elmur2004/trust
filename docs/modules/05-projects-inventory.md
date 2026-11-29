# M5 — Projects, site stores and inventory (الموقع والمخزن)

## Project
Created from an accepted estimate version (or manually). Fields: code, name, client, address, region, geofence (`lat`, `lng`, `radiusM` default 100, optional polygon later), status (`PLANNED, ACTIVE, ON_HOLD, HANDED_OVER, CLOSED`), start/end dates, members (`ProjectMember` with role: MANAGER, SITE_ENGINEER, STOREKEEPER, CLIENT), accepted version, change orders.

Geofence picker: Leaflet + OSM map, search address, drag pin, radius slider, "use my current location" (when the engineer is standing on site at kickoff).

## Stock plan
On project creation the accepted version's BOM roll-up becomes `StockPlan` rows (one per material, in the material's base unit). Approved `ChangeOrder`s add or reduce plan rows (`revisedQty`). Plan never changes silently.

## Stores
- One `Store` per project (`kind = SITE`). The model supports `kind = CENTRAL` for phase 2.
- `StockBalance(storeId, materialId)`: on-hand quantity in base units, maintained only by posting movements.

## Movements (append-only ledger)
| Type | Who | Effect | Required |
|---|---|---|---|
| `RECEIPT` | site engineer / storekeeper | + on-hand | qty in purchase unit (converted), supplier, photo of goods or invoice, optional unit cost, in-app signature |
| `ISSUE` | site engineer | − on-hand | contractor/tradesperson, qty |
| `RETURN_FROM_WORKER` | site engineer | + on-hand | linked contractor, qty (end-of-day returns: "طلع 10 ورجع 3") |
| `RETURN_TO_SUPPLIER` | site engineer / storekeeper | − on-hand | supplier, reason |
| `TRANSFER_OUT` / `TRANSFER_IN` | storekeeper / manager | pair, linked by `counterpartMovementId` | destination store; IN posts when received |
| `WRITE_OFF` | site engineer | − on-hand | reason + photo (damaged/lost) |
| `ADJUST` | manager only | ± | stock count reason; audited |

Rules:
- `qty` is always positive; direction comes from the type. Stored in both the entered unit and the base unit via `MaterialUnitConversion`.
- Posting happens inside one DB transaction: lock the `StockBalance` row (`SELECT … FOR UPDATE`), check, write the movement, update the balance, write `ProjectCostEntry` for receipts with cost, write the audit row.
- On-hand can never go negative (DB `CHECK`). Issuing more than on-hand is rejected with a clear message.
- Corrections are reversal movements (`reversesMovementId`), never edits or deletes.
- **Over-plan**: if `received total + this receipt > revisedPlan` (or the material is not in the plan), the movement is saved as `PENDING_APPROVAL` with a `VarianceRequest` (over qty, over cost, mandatory reason). The manager approves (posts) or rejects. The engineer sees "الكمية دي هتزيد عن المقايسة بـ 2 — محتاج موافقة". Approved variances show on the project as "زيادة عن المقايسة".
- Under-delivery is visible as "remaining to receive" (plan − received), e.g. plan 100 → received 60 → "فاضل 40".

## Purchasing (light)
`PurchaseRequest` (engineer asks for materials for a site, checked against remaining plan) → manager approves → `PurchaseOrder` optional → receipt on site. Supplier bills (`PurchaseInvoice`) are attached to receipts by the accountant to fix the real unit cost.

## Contractors on site
`ContractorAssignment(projectId, contractorId, trade, agreed rate/basis)`, `ContractorWorkLog` (quantities done per day, from tasks), `ContractorPayment` (accountant). Labour cost posts to `ProjectCostEntry`.

## Screens
- Project page tabs: نظرة عامة · المقايسة والتعديلات · المخزن · التاسكات · التقارير · الصور · الشات · المالية · الفريق.
- **Store tab**: one row per material: plan · received · issued · returned · on-hand · remaining · variance, with the striped plan bar. Filters: "over plan", "not received", "low on-hand". Movement history per material.
- Field app **Store**: big buttons استلام · صرف · مرتجع · تالف, scan-free quick pick from the plan list, camera for receipts, works offline (queued, synced later; over-plan check runs on sync).

## Acceptance
- Property test: for any sequence of posted movements, balance == Σ(signed posted qty) and never < 0.
- Two concurrent receipts that together exceed plan: exactly one posts, the other becomes PENDING_APPROVAL.
- Transfer creates two linked movements; destination balance changes only when TRANSFER_IN is confirmed.
- Change order approval updates plan and the store tab immediately.
