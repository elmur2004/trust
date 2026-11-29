# quotations — الكوتيشنز

- Services price list (`saveService`, `service.manage` O, M); free services are stored at 0 (CHECK).
- Quotation lifecycle: DRAFT (lines edit, `recompute` writes discount + subtotal + total in ONE update — CHECK
  total = subtotal − discount) → `sendQuotation` (ONE update: SENT + sentAt + sentById + contentHash + validUntil + bill-to
  snapshot; client → QUOTATION; optional `replacesId` closes the old sent quotation as REJECTED + replacedById)
  → `recordQuotationDecision` (ACCEPTED with total > 0 creates a DRAFT invoice via `finance.createInvoiceFromQuotationInTx`)
  → INVOICED when the accountant issues that invoice. Nightly `quotations.expire`.
- DB triggers: inserted DRAFT, never deleted, frozen after send; lines only while DRAFT (parent locked FOR NO KEY UPDATE).
- Lock order: Quotation → lines → Invoice → Client; `nextNumber` last (`QUO-<year>-NNNN`).
- PDF: `pdf-data.ts` (also builds invoice PDFs) + `src/pdf/templates/document.tsx`; route `/api/pdf/quotation/:id`.
