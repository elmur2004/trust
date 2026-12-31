# M5 — Projects, site stores and inventory (الموقع والمخزن)

## Project

Created from an accepted estimate version (or manually). Fields: code, name, client, address, region, geofence (`lat`, `lng`, `radiusM` default 100, optional polygon later), status (`PLANNED, ACTIVE, ON_HOLD, HANDED_OVER, CLOSED`), start/end dates, members (`ProjectMember` with role: MANAGER, SITE_ENGINEER, STOREKEEPER, CLIENT), accepted version, change orders.

Geofence picker: Leaflet + OSM map, search address, drag pin, radius slider, "use my current location" (when the engineer is standing on site at kickoff).

- The search box also takes a pasted Google Maps link or coordinates. No polygon geofence and no purchase orders in phase 1.
- The client's portal account is added to every project of theirs that is not cancelled, when either is created.
- A PLANNED project made by mistake can be cancelled with a reason (`project.manage`), only while it has no invoices, stock, pending movements or requests, or cost. Its uninvoiced milestones and open change orders go with it.
- A sent change order notifies the client and posts a card in their chat; the decision notifies owner and manager (and the author when refused).

## Stock plan

On project creation the accepted version's BOM roll-up becomes `StockPlan` rows (one per material, in the material's base unit). Approved `ChangeOrder`s add or reduce plan rows (`revisedQty`). Plan never changes silently.

## Stores

- One `Store` per project (`kind = SITE`). The model supports `kind = CENTRAL` for phase 2.
- `StockBalance(storeId, materialId)`: on-hand quantity in base units, maintained only by posting movements.

## Movements (append-only ledger)

| Type                           | Who                         | Effect                                  | Required                                                                                                    |
| ------------------------------ | --------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `RECEIPT`                      | site engineer / storekeeper | + on-hand                               | qty in purchase unit (converted), supplier, photo of goods or invoice, optional unit cost, in-app signature |
| `ISSUE`                        | site engineer               | − on-hand                               | contractor/tradesperson, qty                                                                                |
| `RETURN_FROM_WORKER`           | site engineer               | + on-hand                               | linked contractor, qty (end-of-day returns: "طلع 10 ورجع 3")                                                |
| `RETURN_TO_SUPPLIER`           | site engineer / storekeeper | − on-hand                               | supplier, reason                                                                                            |
| `TRANSFER_OUT` / `TRANSFER_IN` | storekeeper / manager       | pair, linked by `counterpartMovementId` | destination store; IN posts when received                                                                   |
| `WRITE_OFF`                    | site engineer               | − on-hand                               | reason + photo (damaged/lost)                                                                               |
| `ADJUST`                       | manager only                | ±                                       | stock count reason; audited                                                                                 |

Rules:

- `qty` is always positive; direction comes from the type. Stored in both the entered unit and the base unit via `MaterialUnitConversion`.
- Posting happens inside one DB transaction: lock the `StockBalance` row (`SELECT … FOR UPDATE`), check, write the movement, update the balance, write `ProjectCostEntry` for receipts with cost, write the audit row.
- On-hand can never go negative (DB `CHECK`). Issuing more than on-hand is rejected with a clear message.
- Corrections are reversal movements (`reversesMovementId`), never edits or deletes.
- **Over-plan**: if `received total + this receipt > revisedPlan` (or the material is not in the plan), the movement is saved as `PENDING_APPROVAL` with a `VarianceRequest` (over qty, over cost, mandatory reason). The manager approves (posts) or rejects. The engineer sees "الكمية دي هتزيد عن المقايسة بـ 2 — محتاج موافقة". Approved variances show on the project as "زيادة عن المقايسة".
- Under-delivery is visible as "remaining to receive" (plan − received), e.g. plan 100 → received 60 → "فاضل 40".
- **Proof**: a receipt needs a photo of the goods or the delivery note (`inventory.requireReceiptPhoto`, on by default) and a write-off a photo of the damage; without one the user writes why (3 characters or more), and the reason stays on the movement. A photo is used by one movement, and only by the person who uploaded it, on that site.
- **Signature**: the site engineer or storekeeper signs on the phone when recording a receipt or an issue (`inventory.requireSignature`, on by default). Office entries are not signed.
- Field roles never enter or see a price; the unit cost comes from the supplier's bill.

## Purchasing (light)

`PurchaseRequest` (engineer asks for materials for a site, checked against remaining plan) → manager approves → `PurchaseOrder` optional → receipt on site. The manager can also return a request with a comment: the requester sends a corrected one (the returned one is closed) or withdraws it. A pending request can be withdrawn by its requester or by whoever approves requests. A receipt can name an approved request; the request shows received against requested per line and is complete when every line has arrived (derived, not stored). An over-plan variance can only be approved or rejected. Supplier bills (`PurchaseInvoice`) are attached to receipts by the accountant to fix the real unit cost.

- The accountant (and the owner) records a bill with its printed total, supplier, date, optional number and scan; its lines name that supplier's posted, company-bought receipts, from any site, and may add up to less than the total (transport, goods without a receipt), never more.
- The receipt never changes. The difference between the billed figure and the posted cost is a project cost entry dated by the bill, and the store's value moves only by the share of that receipt still in the store (never below zero).
- The bill is recorded in full, whatever went back. What the supplier took back is on their **credit note**: the same form over posted returns to that supplier. The return had already taken its cost off the site, so the note adds the difference between that cost and what the supplier credited. The receipts of a bill show how much of them went back.
- A return can be on one live credit note only, and cannot be reversed while it is. Bills recorded before 2026-12-27 for "what stayed" keep that meaning: a credit note over such a return is refused until the bill is voided and recorded in full.
- A bill or credit note is voided with a reason, never edited: opposite cost entries, the store is worth what it would have been without the bill, and the receipts are free again. A receipt on a live bill cannot be reversed.
- A bill can arrive after the site is handed over or closed. Paying suppliers is not tracked.

## Contractors on site

`ContractorAssignment(projectId, contractorId, trade, agreed rate/basis)`, `ContractorWorkLog` (quantities done per day, from tasks), `ContractorPayment` (accountant). Labour cost posts to `ProjectCostEntry`.

- The contractors tab shows the accepted quantities per contractor, line and day. A value of work (quantity × agreed rate) is shown only for a single per-unit rate and one unit; payments are never automatic.
- A per-unit assignment can hold back a share of the work until the hand-over (خصم لحين التسليم). Next to a value of work the tab then shows what is held and what is due = value − held − paid. It shows only when all of the contractor's assignments on the site agree on one percent, and nothing is held once the last of them ends.
- A contractor payment that is not cash needs a photo or scan of its receipt.

## Screens

- Project page tabs: نظرة عامة · المقايسة والتعديلات · المخزن · التاسكات · التقارير · الصور · الشات · المالية · الفريق.
- **Store tab**: one row per material: plan · received · issued · returned · on-hand · remaining · variance, with the striped plan bar. Filters: "over plan", "not received", "low on-hand". Movement history per material.
- **/inventory** (owner, manager, storekeeper): stores, purchase requests, transfers and over-plan variances across all sites, each with a status filter and counts. A storekeeper's links open the field store, and there the storekeeper sees every request of the site.
- Field app **Store**: big buttons استلام · صرف · مرتجع · تالف, scan-free quick pick from the plan list, camera for receipts, works offline (queued, synced later; over-plan check runs on sync).

## Acceptance

- Property test: for any sequence of posted movements, balance == Σ(signed posted qty) and never < 0.
- Two concurrent receipts that together exceed plan: exactly one posts, the other becomes PENDING_APPROVAL.
- Transfer creates two linked movements; destination balance changes only when TRANSFER_IN is confirmed.
- Change order approval updates plan and the store tab immediately.
