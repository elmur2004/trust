# M9 + M10 + M11 — Custody, client finance, portal lock, client portal

## Custody (العهد)

- `CustodyAccount` per employee. Transactions: `ADVANCE` (accountant gives cash), `SPEND` (engineer records: amount, category, project, invoice photo, note), `RETURN` (cash back), `SETTLE` (accountant closes a period).
- SPEND status: `PENDING → APPROVED | REJECTED (reason)`. Approved spends post `ProjectCostEntry(source=CUSTODY)`. The engineer may correct or cancel a spend while it is pending, is told when one is rejected or an advance is given, and can still spend on a handed-over site until it is closed.
- Balance = advances − approved spends − returns. Field app shows balance and pending spends; spends work offline (queued).
- Settlement screen for the accountant: per engineer, pending items with photos, approve in bulk, settle.

## Client finance

- `PaymentMilestone` (from estimate schedule or manual), `Invoice` (gapless number via `Sequence`, due date, lines, status `DRAFT, ISSUED, PARTIALLY_PAID, PAID, VOID`), `ClientPayment` (method CASH / BANK_TRANSFER / INSTAPAY / CHEQUE / ONLINE, reference, receipt photo, recorded by), `PaymentAllocation` (payment ↔ invoice, partial payments).
- Payments are never deleted; voiding needs a reason and is audited. A quotation whose invoice was voided can be invoiced again (a new draft with the same amounts). A transfer, InstaPay or cheque payment needs its receipt (photo or PDF); cash and online do not. A client may pay before any invoice: the money is kept as credit. A cancelled project takes no new invoice, milestone or lock. A payment request goes to the chat at most once a day per invoice.
- Online payment (Paymob) phase 2: `PaymentProvider` interface with a no-op implementation now.

## Project cash position

`collected = Σ allocations to project invoices`, `spent = Σ ProjectCostEntry`, `position = collected − spent`. Shown on the project and on the accountant/owner dashboards with a trend line.

## Portal lock (قفل البوابة)

- Nightly job (02:30 Cairo) and on every cost/payment event evaluates rules:
  - `NEGATIVE_POSITION`: spent > collected (+ optional tolerance in settings).
  - `OVERDUE_INVOICE`: an issued invoice past due by N days (default 3).
- A match creates a **lock suggestion** for the accountant (dashboard card + notification), never an automatic lock.
- The accountant locks with one click (`PortalLock`, reason, optional message to client). Optionally posts an invoice card in the client chat. A lock can also be set by hand from the project's finance tab (a reason is required); the client and the manager are told of every lock and release.
- While locked, the client portal shows only a full-screen polite invoice card: amount due, invoice number, payment methods, contact button. No gallery, progress, chat or media URLs (enforced in the portal layout guard **and** media/chat routes).
- The lock is per project: another project's accepted estimate (page and PDF) stays open. Documents that belong to no project (quotations, estimates awaiting a decision, service invoices) are closed while any project is locked.
- Unlock: automatic when allocations make the invoice paid (`releasedByPaymentId`), or manual by the accountant. Hidden override "allow until date" (`overrideUntil`) for special cases.

## Client portal

- Login with username/password created by the office.
- Home: hero card (project progress %, current stage, next milestone), "النهارده حصل إيه" feed from accepted daily reports in client wording, upcoming payments.
- Gallery: only `CLIENT_APPROVED` media, grouped by date and by section/item, lightbox, select + download zip, download all.
- Estimate and change orders (client view: no costs, no labour, no margin), accept/reject change orders.
- Invoices and payments history, PDFs. Invoices without a project (service invoices) have their own section.
- Estimates sent and awaiting a decision (read-only, client summary PDF; the office records the decision) and the client's
  sent, accepted and invoiced quotations (PDF). While any of the client's projects is locked these, and invoices without
  a project, are closed.
- Client chat.

## Acceptance

- API test: a locked client calling the gallery, media file, chat or progress endpoints gets 423 with the invoice payload.
- Recording a payment that fully covers the due invoice unlocks immediately.
- Client DTOs are snapshot-tested to contain no cost, labour, contractor or margin fields.
