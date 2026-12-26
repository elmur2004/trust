# quotations — الكوتيشنز

- Services price list (`saveService`, `service.manage` O, M); free services are stored at 0 (CHECK).
- The reason of a discount is for the office: it is never printed on the client's PDF.
- Lifecycle: DRAFT (lines edit, `recompute` writes discount + subtotal + total in ONE update — CHECK
  total = subtotal − discount) → `sendQuotation` (ONE update: SENT + sentAt + sentById + contentHash + validUntil +
  bill-to snapshot; client → QUOTATION) → `recordQuotationDecision` (ACCEPTED with total > 0 creates a DRAFT invoice via
  `finance.createInvoiceFromQuotationInTx`) → INVOICED when the accountant issues it. Nightly `quotations.expire`.
  DRAFT → CANCELLED with `discardQuotation` (frees `SiteVisit.quotationId`; a draft has no invoice, so no fee is lost).
- New version: `duplicateQuotation` sets `versionOfId` when the source is SENT (and returns the open draft if there is
  one). `sendQuotation` closes a still-SENT original of the same client as REJECTED + `replacedById` and moves its visit
  link; otherwise it leaves the original alone and returns `replaced: false`.
- Display status (`status.ts`): PAID / PARTIAL are derived from the invoice when the quotation is INVOICED, never stored.
  Use `displayStatus()` anywhere a status is shown; `QuotationStatusChip` takes its result. The list hides CANCELLED
  unless filtered for.
- Search: `idsMatching` on the quotation number and the client.
- DB triggers: inserted DRAFT, never deleted, frozen after send; lines only while DRAFT (parent locked FOR NO KEY UPDATE).
- Lock order: Quotation (draft, then its original) → lines → Invoice → Client; `nextNumber` last (`QUO-<year>-NNNN`).
- PDF: `pdf-data.ts` (also builds invoice PDFs) + `src/pdf/templates/document.tsx`; route `/api/pdf/quotation/:id`. The
  quotation prints unit and status, so `quotationPdfKey` includes the display status.
- The editor's fields are controlled and save when left; "Send" first saves whatever is still unsaved and sends nothing
  if a save is refused (the same in the change-order editor and in the estimate editor's submit, `editor/unsaved.ts`).
  A line typed in the add row and not added stops the send.
- An INVOICED quotation whose invoices are all VOID offers a new draft invoice (`finance/service.reinvoiceQuotation`).
