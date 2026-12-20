-- A payment may be allocated to the same invoice more than once.
--
-- Allocations are insert-only (payment_allocation_guard), so an allocation can never be raised later. With the
-- unique (paymentId, invoiceId) pair, credit left on a payment could never return to an invoice that payment had
-- already paid part of: e.g. an invoice of 10,000 paid 3,000 + 7,000 (the second payment being 9,000, so 2,000
-- stays as credit); when the first payment is voided the invoice reopens by 3,000, yet the 2,000 of credit could not
-- be applied to it. The amounts stay guarded as before: Σ allocations of a payment ≤ its amount
-- (check_payment_allocation) and Σ live allocations of an invoice ≤ its total (check_allocation_invoice_cap).
--
-- A small table; a plain (blocking) index build is fine.

-- DropIndex
DROP INDEX "PaymentAllocation_paymentId_invoiceId_key";

-- CreateIndex
CREATE INDEX "PaymentAllocation_paymentId_invoiceId_idx" ON "PaymentAllocation"("paymentId", "invoiceId");
