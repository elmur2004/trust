# finance — الفواتير والدفعات وقفل البوابة

Spec: `docs/modules/09-custody-finance-portal.md` (Client finance, Portal lock); defaults `docs/plans/phase-7.md` (Q5–Q11).

- Invoices:
  - `service.ts`: from a quotation (phase 3); issue (number from `nextNumber`, this year, no future date, bill-to snapshot); draft edit/delete.
  - `payments.ts`: `createMilestoneInvoice` (one live invoice per milestone), `createManualInvoice`, `voidInvoice` (no live payments, no active lock showing it; reason).
- Payments (`payments.ts`):
  - `recordPayment`: owner/accountant; idempotent by clientMutationId. Explicit split, or the invoice an active portal lock shows first and then oldest due first; the remainder stays as credit (`allocateCredit` may put it back on an invoice the same payment already paid part of: allocation rows are insert-only and a pair may repeat). `applyAllocations` releases locks whose invoice becomes PAID. Posts a `payment_received` card. After the commit it re-evaluates the lock rules.
  - `allocateCredit`; `voidPayment` (a reason; reopens the invoices; never re-locks).
- **Lock order**: payment → invoices (sorted, FOR UPDATE) → portal locks → chat card → `nextNumber`. The DB caps allocations at each invoice's open amount (`payment_allocation_invoice_cap`).
- Lock engine (`lock.ts`):
  - `evaluateProject`/`evaluateAll` only **suggest**: NEGATIVE_POSITION, or OVERDUE_INVOICE past `finance.lock.overdueDays`. Advisory lock per project; cleared conditions become RESOLVED; snoozed dismissals are respected.
  - `lockPortal` (needs an open invoice of the project; optional invoice card), `unlockPortal` (reason), `setOverride` (≤ `finance.lock.overrideMaxDays`, hidden from the client), `dismissSuggestion` (reason + snooze).
  - Worker job `finance.lock-suggestions` at 02:30.
- **Position** (`position.ts`): collected (live allocations to the project's invoices) − spent (Σ `ProjectCostEntry`). All arithmetic goes through `src/lib/money.ts`.
- **Portal side**: `portal/lock.ts` `assertPortalOpen` (423 with the lock payload) on every client data route; `portal/dto.portal.ts` whitelists the invoice, payment and lock.
