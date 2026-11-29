# custody — العهد

Spec: `docs/modules/09-custody-finance-portal.md` (Custody); defaults `docs/plans/phase-7.md` (Q1–Q4).

- Writes only in `service.ts`:
  - `recordSpend`: engineer; PENDING; idempotent by clientMutationId. The receipt comes from `invoiceAssetId` or from `photoMutationId`, the outbox photo sent first. A spend needs a receipt or `noReceiptReason` while `custody.requireReceiptPhoto` is on, and must be on one of the engineer's sites in a category from `custody.categories`.
  - `cancelSpend`: own PENDING only.
  - `reviewSpends`: bulk approve/reject; a reject needs a reason; never your own spend. Approval posts `ProjectCostEntry(CUSTODY)`.
  - `recordAdvance` / `recordReturn`: approved at once.
  - `correctTx`: a reversing row; for a spend it also negates the cost entry.
  - `settle`: no PENDING; writes `CustodySettlement` and stamps the decided rows.
- **Lock order**: custody accounts (sorted) → transactions (sorted, FOR UPDATE) → cost entries. The account `balance` is a projection checked by DB triggers (`custody_spend_project`, `custody_settlement_sum`, the settlement guard).
- **Reads** (`repo.ts`): `myCustody` (field: own account only), `custodyOverview` (accountant; employees with pending spends first, plus site engineers without an account yet), `custodyAccountSheet`.
- **Receipts**: RECEIPT media, readable by the uploader and finance roles only (`media/service.readableMedia`).
- **UI**: field `components/field-custody.tsx` (offline spend through the outbox); staff `components/staff-custody.tsx`.
