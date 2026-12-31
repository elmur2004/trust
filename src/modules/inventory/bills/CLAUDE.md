# inventory/bills — فواتير الموردين وإشعارات الخصم, and the company-wide contractor payments list

Spec: `docs/modules/05-projects-inventory.md` "Purchasing". Screens: `/finance/bills[/new|/:id]`,
`/finance/contractor-payments`.

- **Who**: `finance.manage` records, voids and adds the scan; `finance.view` reads. Field roles never see any of it
  (`billedReceipts`, used by the store history, answers nobody else).
- **Writes** only in `service.ts` (`recordBill`, `voidBill`, `attachScan`), audited as `purchase.bill.*`. The database
  refuses the rest (constraints.sql "completion"): no edit or delete, lines only in the bill's own transaction, one
  live line per receipt, no reversal of a billed receipt, one live number per supplier and kind.
- **Money**: `adjustment = amount − (receipt cost − returnedCost)` → one `ProjectCostEntry(PURCHASE_INVOICE, sourceId = line id)` on the
  receipt's project, dated by the bill's day in Cairo. The store's value moves by what `../valuation.ts` says: the
  store's movements are replayed as if the billed price had been known from the first day, before and after
  (`stockValueDelta`, never below zero). Void: opposite entry dated today, and the
  replay without the line (`voidValueDelta`). The order bills are recorded in never matters.
- **Supplier returns** (owner, 2026-12-27): the bill charges for the whole delivery; the return is on a credit note, the
  same document with `credit = true` over posted `RETURN_TO_SUPPLIER` movements. The return already took its cost off the
  site, so `adjustment = costBefore − amount`. One live note per return; a noted return cannot be reversed.
- **Bills of before that day** charged for what stayed: they keep `returnedQty`/`returnedCost` on the line, and a credit
  note over a return such a bill already netted is refused (`CREDIT_ALREADY_NET`, `billedNetOf`): void, record in full.
- **Lock order**: bill row → receipts by id → balances by (store, material) → projects (FOR SHARE) by id.
- **Known approximation**: goods transferred, written off or returned before the bill keep the cost they moved at; the
  difference stays on the site that received them first. A return posted while a bill is live keeps that price if the
  bill is voided later.
- **Out of scope** (not in the spec): paying suppliers. There is no supplier balance; a supplier's "account" is the
  bills list and the receipts without a bill, filtered by supplier.
- Tests: `__tests__/bills.int.test.ts`, `__tests__/screens.test.tsx`; `src/test/ledger-reconcile.ts` checks bill lines,
  their cost entries and store value = Σ movements + Σ bill deltas + Σ void deltas (balances without reversals).
