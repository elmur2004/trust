# custody — العهد

Spec: `docs/modules/09-custody-finance-portal.md` (Custody); defaults `docs/plans/phase-7.md` (Q1–Q4).

- Writes only in `service.ts`:
  - `recordSpend`: engineer; PENDING; idempotent by clientMutationId. The receipt comes from `invoiceAssetId` or from `photoMutationId`, the outbox photo sent first. A spend needs a receipt or `noReceiptReason` while `custody.requireReceiptPhoto` is on, and must be on one of the engineer's sites in a category from `custody.categories`.
  - `editSpend`: own PENDING only, same checks as recording, may keep the receipt; replay is recognised by the clientMutationId in the `custody.edit` audit row.
  - One receipt photo proves one live spend and no stock movement (`takeReceipt`, asset row locked) → `RECEIPT_USED`.
  - `cancelSpend`: own PENDING only.
  - `reviewSpends`: bulk approve/reject; a reject needs a reason; never your own spend. The screen sends the `seen` token of every row (`seen.ts`): a spend edited after the page was opened stays PENDING and comes back in `changed`. Approval posts `ProjectCostEntry(CUSTODY)`.
  - `recordAdvance` / `recordReturn`: approved at once.
  - `correctTx`: a reversing row; for a spend it also negates the cost entry.
  - `settle`: no PENDING; writes `CustodySettlement` and stamps the decided rows.
- **Lock order**: custody accounts (sorted) → transactions (sorted, FOR UPDATE) → cost entries. The account `balance` is a projection checked by DB triggers (`custody_spend_project`, `custody_settlement_sum`, the settlement guard).
- **Reads** (`repo.ts`): `myCustody` (field: own account only), `custodyOverview` (accountant; employees with pending spends first, plus site engineers without an account yet), `custodyAccountSheet`.
- **Receipts**: RECEIPT media, readable by the uploader and finance roles only (`media/service.readableMedia`).
- **UI**: field `components/field-custody.tsx` (offline spend through the outbox); staff `components/staff-custody.tsx`.
- Editing keeps the spend's own site even after the engineer left its team (membership is asked only when it moves);
  withdrawing too. A new receipt photo still needs membership (the upload route), so the form disables it there.
- Lists return every PENDING spend; the 40 (phone) / 200 (sheet) limit is for decided history only.
