# Phase 7 plan — custody, client finance, portal lock, client portal, chats

Spec: `docs/modules/09-custody-finance-portal.md`, `docs/modules/10-chat-media.md` (Chats). Planned with the `spec-planner` agent; applied defaults are recorded as "owner to confirm" in `docs/00-requirements.md` §5.

## Order (as built)

1. Migration `20261129200000_phase7_finance_portal_chat`:
   - `CustodySettlement`; real FKs on `CustodyTransaction.settlementId` / `invoiceAssetId`.
   - Custody spend/settlement guards (a SPEND needs a project and is inserted PENDING; settlement sums must match its rows).
   - Invoice void provenance (`voidedAt`/`voidedById` with the reason) and one live invoice per milestone.
   - `ClientPayment.clientMutationId` / `voidedById` / `receiptAsset`, plus the trigger capping allocations at each invoice's open amount.
   - `LockSuggestion`: `invoiceId`, `dismissReason`, `snoozedUntil`, a status CHECK and one OPEN per rule/invoice.
   - `PortalLock`: override and release columns set once and together; `guard_portal_lock`; `NOTIFY portal_lock`.
   - `Message.mentionUserIds`, `guard_message`, `NOTIFY chat_message` on INSERT and UPDATE.
   - `ConversationMember.lastSeenAt`; conversations are never deleted; two conversations backfilled per project.
2. Migration `20261129201000_estimate_line_client_note`: the per-line client note ("ملاحظات") from the company's own estimate files.
3. Money helpers (`src/lib/money.ts`): `invoiceOpenAmount`, `allocateInOrder`, `custodyBalance`, `cashPosition`, `positionBelowTolerance`.
4. Services:
   - Custody: spend (idempotent; the receipt photo is a separate outbox item), cancel, bulk review (posts `ProjectCostEntry(CUSTODY)`), advance/return, correction, settle.
   - Finance: milestone and manual invoices, void; payment (idempotent, oldest due first, the remainder kept as credit), credit allocation, payment void; cash position.
   - Lock engine: nightly and after every payment. Rules only suggest. Lock, unlock with a reason, hidden override, dismiss with a snooze. Auto-release when the lock's invoice is PAID.
   - Chat: membership rule, send (idempotent), read/seen, edit/delete within the window, moderation, system cards, push.
5. Routes:
   - Chat: `/api/chat/stream` (SSE over one `LISTEN` client per process; 15 s polling fallback), `/api/chat/[conversationId]/messages` (GET `?after`, POST), `/read`, `/api/chat/messages/[messageId]` (PATCH/DELETE).
   - Field custody: `/api/v1/field/custody` (GET/POST) and `/[txId]/cancel`.
   - Staff photo upload: `/api/media/upload`. Invoice PDF: clients get their own invoices.
6. Portal under `/portal/[projectId]/…`:
   - A layout guard shows only the invoice card while the project is locked.
   - Pages: home (weighted progress), gallery, chat, invoices and payments, estimate with change-order decisions.
   - DTO whitelists for invoices, payments, the lock, cards and messages.
7. UI:
   - Staff: `/custody` (exception-first) and the account sheet; `/finance` tabs (invoices, payments, positions, locks); project tabs المالية and الشات.
   - Field: العهدة (balance, pending, history, new spend with a receipt photo or a reason; works offline) and المحادثات from المزيد.
8. Worker: `finance.lock-suggestions` at 02:30 (one failing project never stops the run).
9. Seed `prisma/seed-finance.ts`; tests (money units, integration finance 5 + custody/chat 3, portal DTO 5, e2e 5); reviews.

## Defaults (Q1–Q18)

| #   | Topic                       | Default applied                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Custody flow                | The accountant records ADVANCE/RETURN (approved at once). The engineer records a SPEND (PENDING) and the accountant approves or rejects it directly, in bulk, never their own. "Settle" needs no PENDING spend; it writes a `CustodySettlement` (opening, advances, spends, returns, closing) and stamps the decided rows.                                                                                                       |
| Q2  | Negative balance            | Allowed: the office owes the engineer. Shown in red ("الشركة مدينة له") and paid back with an advance.                                                                                                                                                                                                                                                                                                                           |
| Q3  | Receipt photo               | Required (`custody.requireReceiptPhoto` = true). "مفيش فاتورة" is allowed with a written reason, which is shown to the accountant.                                                                                                                                                                                                                                                                                               |
| Q4  | Spend site and category     | One of the engineer's active sites (the service refuses a site that has not started or is closed, 2026-12-20; a project with a spend still pending cannot be closed). Categories come from `custody.categories` (نقل، مواد صغيرة، عدد وأدوات، إكراميات، أكل وشرب، أخرى).                                                                                                                                                         |
| Q5  | Who records payments        | Owner and accountant only (`finance.manage`). The service accepts a receipt photo, but the dialog has no upload yet, so a receipt is optional for every method (planned: required for transfer/InstaPay/cheque).                                                                                                                                                                                                                 |
| Q6  | Allocation order            | The invoice an active portal lock shows first (2026-12-20, so paying the lock card's amount opens the portal), then oldest due first (due date, issue date, number) across the client's open invoices; the remainder stays as client credit, allocated later with "توزيع الرصيد". The service also takes an explicit split; the dialog has no editable preview yet.                                                              |
| Q7  | Cash position               | Collected = live allocations to the project's invoices (quotation invoices without a project don't count). Spent = Σ `ProjectCostEntry` (stock, labour, contractors, approved custody). No trend chart yet (phase 9 dashboards).                                                                                                                                                                                                 |
| Q8  | Lock rules                  | `NEGATIVE_POSITION` when the position is below `finance.lock.negativeTolerance` (0). `OVERDUE_INVOICE` per invoice with an open amount more than `finance.lock.overdueDays` (3) past due. Evaluated at 02:30, after every payment, and on "راجع القواعد دلوقتي". A dismissal needs a reason and snoozes the same suggestion for `finance.lock.dismissSnoozeDays` (7).                                                            |
| Q9  | A lock needs an invoice     | Yes: the card shows its number and open amount. For a negative-position suggestion the accountant picks one of the project's open invoices.                                                                                                                                                                                                                                                                                      |
| Q10 | Auto-unlock                 | When the lock's invoice becomes PAID (`releasedByPaymentId`). A partial payment keeps the lock; voiding a payment never re-locks.                                                                                                                                                                                                                                                                                                |
| Q11 | Hidden override             | "سماح مؤقت" up to `finance.lock.overrideMaxDays` (30) days (until 23:59 Cairo on the chosen day): the portal opens, the lock stays recorded. Owner/accountant only, audited, never shown to the client.                                                                                                                                                                                                                          |
| Q12 | Portal pages                | Home: progress weighted by line totals, the stage, the next milestone and the next payment. Also gallery, chat, invoices with payments and PDFs, and the estimate (client view) with change orders. When locked, every page of the project shows only the card: invoice number, open amount, due date, the accountant's message, payment instructions (`finance.portal.paymentInstructions`), the invoice PDF and a call button. |
| Q13 | Change orders in the portal | The client may accept or reject a SUBMITTED change order (PORTAL channel, audited with the session). Estimate acceptance stays staff-recorded until the client-password question is answered.                                                                                                                                                                                                                                    |
| Q14 | Chat membership             | Client chat: the project's client, its site engineers and all owners/managers/accountants. Internal chat: the same staff plus storekeepers who are project members; never the client. Access is checked by this rule, not by member rows.                                                                                                                                                                                        |
| Q15 | Edit/delete                 | The author may edit or delete within `chat.editWindowMinutes` (15); a deleted message stays as "الرسالة دي اتمسحت". Cards are never edited. Owner/manager may delete others' messages (`chat.moderate`).                                                                                                                                                                                                                         |
| Q16 | Push                        | Pushed to the project's site engineers (and the client for the client chat) plus anyone mentioned. Skipped for the author, members seen on the chat in the last minute, and muted members. One notification per conversation is replaced by the next (tag).                                                                                                                                                                      |
| Q17 | Attachments                 | Staff may attach their own site photos (images through the media pipeline). Clients see attachments of their project's client chat only, and get 423 while locked. Clients send text only for now; PDFs and voice notes come later.                                                                                                                                                                                              |
| Q18 | Supplier bills              | `PurchaseInvoice` stays out of scope (phase 8/9 or later).                                                                                                                                                                                                                                                                                                                                                                       |

## Not built in this phase (follow-ups)

- An editable allocation preview and a receipt upload in the payment dialog (Q5/Q6).
- Position trend chart (Q7) and the dashboard cards for lock suggestions and custody to settle (phase 9).
- Editing a pending spend: cancel and record it again.
- An outbox for field chat messages: the field chat needs a signal; custody spends and photos do not.
- Client attachments in chat (Q17).
