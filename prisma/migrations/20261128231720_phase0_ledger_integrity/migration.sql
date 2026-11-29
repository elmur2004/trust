-- AlterTable
ALTER TABLE "CustodyTransaction" ALTER COLUMN "status" SET DEFAULT 'PENDING';

-- CreateIndex
CREATE INDEX "PortalLock_suggestionId_idx" ON "PortalLock"("suggestionId");

-- CreateIndex
CREATE INDEX "PortalLock_releasedByPaymentId_idx" ON "PortalLock"("releasedByPaymentId");

-- AddForeignKey
ALTER TABLE "PortalLock" ADD CONSTRAINT "PortalLock_suggestionId_fkey" FOREIGN KEY ("suggestionId") REFERENCES "LockSuggestion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PortalLock" ADD CONSTRAINT "PortalLock_releasedByPaymentId_fkey" FOREIGN KEY ("releasedByPaymentId") REFERENCES "ClientPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─────────────────────────────────────────────────────────────
-- Raw SQL (catalogued in prisma/sql/constraints.sql, section 20261128231720_phase0_ledger_integrity)
-- ─────────────────────────────────────────────────────────────
-- Guards raise "immutable: …" (SQLSTATE P0001); src/lib/http/problem.ts maps them to HTTP 423.
-- Parent/peer rows are read FOR NO KEY UPDATE, as in 20261128224538_phase0_schema_guards.
-- Isolation: two checks below look for SIBLING rows another writer may have just inserted (Σ allocations of a
-- payment; the other side of a transfer pair). They take the shared row lock first and then read, which is only
-- sound in READ COMMITTED (Prisma's default), where each statement of a trigger function takes a fresh snapshot
-- and so sees what the lock holder committed. Under REPEATABLE READ or SERIALIZABLE (mixed with READ COMMITTED
-- writers) the snapshot predates that commit and both writers pass (reproduced: 600 allocated against a 500
-- payment). Those two checks therefore refuse to run outside READ COMMITTED. The other guards are not affected:
-- a concurrent state change UPDATEs the parent row, which makes a snapshot-isolation locker fail with 40001.

-- ─────────────────────────── Client finance ───────────────────────────
-- ClientPayment: a payment is recorded first and voided later (an audited UPDATE); it is never inserted voided.
CREATE OR REPLACE FUNCTION forbid_voided_client_payment_insert() RETURNS trigger AS $$
BEGIN
  IF NEW."voidedAt" IS NOT NULL OR NEW."voidReason" IS NOT NULL THEN
    RAISE EXCEPTION 'immutable: client payment % cannot be created voided; record it, then void it with a reason', NEW."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER client_payment_insert_guard
  BEFORE INSERT ON "ClientPayment"
  FOR EACH ROW EXECUTE FUNCTION forbid_voided_client_payment_insert();

-- Invoice: inserted as DRAFT only. Issuing (number, issueDate, bill-to snapshot) is an UPDATE, so the issued
-- state is always reached through invoice_issued_guard and the CHECKs on the transition.
CREATE OR REPLACE FUNCTION forbid_non_draft_invoice_insert() RETURNS trigger AS $$
BEGIN
  IF NEW."status" <> 'DRAFT' THEN
    RAISE EXCEPTION 'immutable: invoice % cannot be created as %; insert it as DRAFT, then issue it', NEW."id", NEW."status";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER invoice_insert_guard
  BEFORE INSERT ON "Invoice"
  FOR EACH ROW EXECUTE FUNCTION forbid_non_draft_invoice_insert();

-- PaymentAllocation: insert-only. A wrong allocation is corrected by voiding the payment (its allocations then
-- stop counting towards paidAmount) and recording it again. On INSERT:
--   · the payment is not voided;
--   · the invoice is ISSUED or PARTIALLY_PAID and belongs to the payment's client (Invoice.clientId);
--   · Σ allocations of the payment (including this one) ≤ payment amount.
-- Lock order payment → invoice, the same order as recording or voiding a payment. The payment lock serialises
-- allocations of one payment, so the Σ read after it sees every committed allocation (READ COMMITTED only, see
-- the isolation note above).
-- Not checked here (service): the allocation not exceeding the invoice's open amount.
CREATE OR REPLACE FUNCTION check_payment_allocation() RETURNS trigger AS $$
DECLARE
  payment_client    text;
  payment_amount    numeric;
  payment_voided_at timestamptz;
  allocated         numeric;
  invoice_client    text;
  invoice_status    text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'immutable: payment allocation % cannot be changed or deleted; void the payment and record it again', OLD."id";
  END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'immutable: payment allocations must be written in a READ COMMITTED transaction (this one is %)',
      current_setting('transaction_isolation');
  END IF;
  SELECT p."clientId", p."amount", p."voidedAt" INTO payment_client, payment_amount, payment_voided_at
  FROM "ClientPayment" p WHERE p."id" = NEW."paymentId"
  FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF; -- the FK reports the unknown payment
  IF payment_voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'immutable: client payment % is void; it cannot be allocated', NEW."paymentId";
  END IF;
  SELECT i."clientId", i."status" INTO invoice_client, invoice_status
  FROM "Invoice" i WHERE i."id" = NEW."invoiceId"
  FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF; -- the FK reports the unknown invoice
  IF invoice_status NOT IN ('ISSUED', 'PARTIALLY_PAID') THEN
    RAISE EXCEPTION 'immutable: invoice % is %; payments can be allocated only to ISSUED or PARTIALLY_PAID invoices',
      NEW."invoiceId", invoice_status;
  END IF;
  IF invoice_client <> payment_client THEN
    RAISE EXCEPTION 'immutable: client payment % and invoice % belong to different clients', NEW."paymentId", NEW."invoiceId";
  END IF;
  SELECT COALESCE(sum(a."amount"), 0) INTO allocated
  FROM "PaymentAllocation" a WHERE a."paymentId" = NEW."paymentId";
  IF allocated + NEW."amount" > payment_amount THEN
    RAISE EXCEPTION 'immutable: client payment % : allocations % + % would exceed the payment amount %',
      NEW."paymentId", allocated, NEW."amount", payment_amount;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- The schema_guards trigger fired on INSERT OR UPDATE only; re-create it to cover DELETE too.
DROP TRIGGER payment_allocation_guard ON "PaymentAllocation";
CREATE TRIGGER payment_allocation_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "PaymentAllocation"
  FOR EACH ROW EXECUTE FUNCTION check_payment_allocation();

-- ─────────────────────────── Stock ledger ───────────────────────────
-- A TRANSFER_IN always points at its TRANSFER_OUT, and only a TRANSFER_IN does (was one-way); never at itself.
ALTER TABLE "StockMovement" DROP CONSTRAINT stock_movement_counterpart_link;
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_transfer_in_link
  CHECK (("type" = 'TRANSFER_IN') = ("counterpartMovementId" IS NOT NULL)
         AND ("counterpartMovementId" IS NULL OR "counterpartMovementId" <> "id"));

-- Ledger links (INSERT; UPDATE of a pending row that touches them or moves it to POSTED):
--   · a REVERSAL reverses a POSTED movement with the same store, material and qtyBase (full reversal);
--   · a TRANSFER_IN pairs with a POSTED TRANSFER_OUT of the same material and qtyBase in another store;
--   · a TRANSFER_OUT is never both received and reversed:
--       - a REVERSAL of a TRANSFER_OUT (recorded, or pending → POSTED) needs no non-REJECTED TRANSFER_IN of it
--         (reject the pending TRANSFER_IN first; goods already received go back with a new transfer);
--       - a TRANSFER_IN (recorded, or pending → POSTED) needs no non-REJECTED REVERSAL of its TRANSFER_OUT.
--     Both paths lock the TRANSFER_OUT row FOR NO KEY UPDATE before looking for the other side, so a reversal
--     and a receipt of the same TRANSFER_OUT are serialised (READ COMMITTED only, see the isolation note above).
--     (The row is POSTED, hence frozen: the lock fires no UPDATE trigger, and it does not conflict with the
--     FOR KEY SHARE taken by FK checks.) A REJECTED REVERSAL/TRANSFER_IN never moved stock, so it does not count.
-- The earlier version skipped all checks when only status/postedAt changed; a move to POSTED now re-runs them.
CREATE OR REPLACE FUNCTION check_stock_movement_links() RETURNS trigger AS $$
DECLARE
  ref_type     text;
  ref_status   text;
  ref_store    text;
  ref_material text;
  ref_qty      numeric;
  other_id     text;
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW."type" = OLD."type" AND NEW."storeId" = OLD."storeId" AND NEW."materialId" = OLD."materialId"
     AND NEW."qtyBase" = OLD."qtyBase"
     AND NEW."reversesMovementId" IS NOT DISTINCT FROM OLD."reversesMovementId"
     AND NEW."counterpartMovementId" IS NOT DISTINCT FROM OLD."counterpartMovementId"
     AND NOT (NEW."status" = 'POSTED' AND OLD."status" <> 'POSTED') THEN
    RETURN NEW;
  END IF;
  IF NEW."reversesMovementId" IS NOT NULL THEN
    SELECT m."type", m."status", m."storeId", m."materialId", m."qtyBase"
      INTO ref_type, ref_status, ref_store, ref_material, ref_qty
    FROM "StockMovement" m WHERE m."id" = NEW."reversesMovementId"
    FOR NO KEY UPDATE;
    IF NOT FOUND OR ref_status <> 'POSTED' THEN
      RAISE EXCEPTION 'immutable: REVERSAL % must reverse a POSTED movement (% is %)',
        NEW."id", NEW."reversesMovementId", COALESCE(ref_status, 'missing');
    END IF;
    IF ref_store <> NEW."storeId" OR ref_material <> NEW."materialId" OR ref_qty <> NEW."qtyBase" THEN
      RAISE EXCEPTION 'immutable: REVERSAL % must match the store, material and qtyBase of movement %',
        NEW."id", NEW."reversesMovementId";
    END IF;
    IF ref_type = 'TRANSFER_OUT' AND NEW."status" <> 'REJECTED' THEN
      IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'immutable: a REVERSAL of a TRANSFER_OUT must be written in a READ COMMITTED transaction (this one is %)',
          current_setting('transaction_isolation');
      END IF;
      SELECT t."id" INTO other_id FROM "StockMovement" t
      WHERE t."counterpartMovementId" = NEW."reversesMovementId" AND t."status" <> 'REJECTED';
      IF FOUND THEN
        RAISE EXCEPTION 'immutable: TRANSFER_OUT % has TRANSFER_IN %; it cannot be reversed (reject the pending TRANSFER_IN, or transfer the goods back)',
          NEW."reversesMovementId", other_id;
      END IF;
    END IF;
  END IF;
  IF NEW."counterpartMovementId" IS NOT NULL THEN
    SELECT m."type", m."status", m."storeId", m."materialId", m."qtyBase"
      INTO ref_type, ref_status, ref_store, ref_material, ref_qty
    FROM "StockMovement" m WHERE m."id" = NEW."counterpartMovementId"
    FOR NO KEY UPDATE;
    IF NOT FOUND OR ref_type <> 'TRANSFER_OUT' OR ref_status <> 'POSTED' THEN
      RAISE EXCEPTION 'immutable: TRANSFER_IN % must pair with a POSTED TRANSFER_OUT (% is % %)',
        NEW."id", NEW."counterpartMovementId", COALESCE(ref_status, 'missing'), COALESCE(ref_type, '');
    END IF;
    IF ref_material <> NEW."materialId" OR ref_qty <> NEW."qtyBase" OR ref_store = NEW."storeId" THEN
      RAISE EXCEPTION 'immutable: TRANSFER_IN % must match the material and qtyBase of TRANSFER_OUT % and use another store',
        NEW."id", NEW."counterpartMovementId";
    END IF;
    IF NEW."status" <> 'REJECTED' THEN
      IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'immutable: a TRANSFER_IN must be written in a READ COMMITTED transaction (this one is %)',
          current_setting('transaction_isolation');
      END IF;
      SELECT r."id" INTO other_id FROM "StockMovement" r
      WHERE r."reversesMovementId" = NEW."counterpartMovementId" AND r."status" <> 'REJECTED';
      IF FOUND THEN
        RAISE EXCEPTION 'immutable: TRANSFER_OUT % was reversed by %; TRANSFER_IN % cannot be recorded or posted',
          NEW."counterpartMovementId", other_id, NEW."id";
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ─────────────────────────── Payroll ───────────────────────────
-- A LOCKED/PAID run carries the evidence of its lifecycle; it is locked only after the dispute window ends.
ALTER TABLE "PayrollRun" ADD CONSTRAINT payroll_run_locked_has_evidence
  CHECK ("status" NOT IN ('LOCKED', 'PAID') OR (
           "lockedAt" IS NOT NULL AND "inputsHash" IS NOT NULL AND "computedAt" IS NOT NULL
           AND "disputeWindowEndsAt" IS NOT NULL AND "lockedAt" >= "disputeWindowEndsAt"));
ALTER TABLE "PayrollRun" ADD CONSTRAINT payroll_run_paid_has_payout_date
  CHECK ("status" <> 'PAID' OR "payoutDate" IS NOT NULL);

-- PayrollRun UPDATE/DELETE: LOCKED/PAID frozen as before (LOCKED → LOCKED|PAID may change status + payoutDate);
-- additionally → LOCKED only from DISPUTE_WINDOW and → PAID only from LOCKED (the frozen branch).
CREATE OR REPLACE FUNCTION forbid_locked_payroll_run_change() RETURNS trigger AS $$
BEGIN
  IF OLD."status" IN ('LOCKED', 'PAID') THEN
    IF TG_OP = 'UPDATE'
       AND OLD."status" = 'LOCKED' AND NEW."status" IN ('LOCKED', 'PAID')
       AND (to_jsonb(NEW) - 'status' - 'payoutDate') = (to_jsonb(OLD) - 'status' - 'payoutDate') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'immutable: payroll run % is %; it cannot be changed or deleted', OLD."id", OLD."status";
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF NEW."status" = 'LOCKED' AND OLD."status" <> 'DISPUTE_WINDOW' THEN
    RAISE EXCEPTION 'immutable: payroll run % is %; it can be LOCKED only from DISPUTE_WINDOW', OLD."id", OLD."status";
  END IF;
  IF NEW."status" = 'PAID' THEN
    RAISE EXCEPTION 'immutable: payroll run % is %; only a LOCKED run can be marked PAID', OLD."id", OLD."status";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- PayrollRun INSERT (trigger payroll_run_insert_guard): a run starts as DRAFT (was: not LOCKED/PAID).
CREATE OR REPLACE FUNCTION forbid_frozen_payroll_run_insert() RETURNS trigger AS $$
BEGIN
  IF NEW."status" <> 'DRAFT' THEN
    RAISE EXCEPTION 'immutable: payroll run % cannot be created as %; it starts as DRAFT and goes through compute, review and the dispute window', NEW."id", NEW."status";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ─────────────────────────── Estimates ───────────────────────────
-- A sent version carries the hash of its frozen snapshot (written in the UPDATE that sets sentAt).
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_sent_has_content_hash
  CHECK ("sentAt" IS NULL OR "contentHash" IS NOT NULL);
-- A discount carries its reason.
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_discount_has_reason
  CHECK ("discountAmount" <= 0 OR "discountReason" IS NOT NULL);
-- A price override carries its reason and who made it.
ALTER TABLE "EstimateLine" ADD CONSTRAINT estimate_line_override_has_reason
  CHECK ("overrideUnitPrice" IS NULL OR ("overrideReason" IS NOT NULL AND "overrideById" IS NOT NULL));

-- EstimateVersion: inserted as DRAFT only (sending, acceptance etc. are UPDATEs through the guard below).
CREATE OR REPLACE FUNCTION forbid_non_draft_estimate_version_insert() RETURNS trigger AS $$
BEGIN
  IF NEW."status" <> 'DRAFT' THEN
    RAISE EXCEPTION 'immutable: estimate version % cannot be created as %; insert it as DRAFT', NEW."id", NEW."status";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER estimate_version_insert_guard
  BEFORE INSERT ON "EstimateVersion"
  FOR EACH ROW EXECUTE FUNCTION forbid_non_draft_estimate_version_insert();

-- EstimateVersion header, as in schema_guards except that ACCEPTED is final: ACCEPTED → SUPERSEDED is no longer
-- allowed. After acceptance, scope changes go through change orders; superseding would let a second version
-- become ACCEPTED (the partial unique index only sees one at a time) while Project.acceptedVersionId still
-- points at the old one. Allowed moves: SENT → ACCEPTED | REJECTED | SUPERSEDED | EXPIRED,
-- REJECTED | EXPIRED → SUPERSEDED.
CREATE OR REPLACE FUNCTION forbid_sent_estimate_version_change() RETURNS trigger AS $$
BEGIN
  IF OLD."sentAt" IS NULL THEN RETURN NEW; END IF;
  IF NEW."sentAt" IS DISTINCT FROM OLD."sentAt" THEN
    RAISE EXCEPTION 'immutable: estimate version % has been sent; sentAt cannot change', OLD."id";
  END IF;
  IF NEW."status" <> OLD."status" AND NOT (
       (OLD."status" = 'SENT' AND NEW."status" IN ('ACCEPTED', 'REJECTED', 'SUPERSEDED', 'EXPIRED'))
    OR (OLD."status" IN ('REJECTED', 'EXPIRED') AND NEW."status" = 'SUPERSEDED')) THEN
    IF OLD."status" = 'ACCEPTED' THEN
      RAISE EXCEPTION 'immutable: estimate version % is ACCEPTED; it is final (changes after acceptance are change orders)', OLD."id";
    END IF;
    RAISE EXCEPTION 'immutable: estimate version % is %; it cannot move to %', OLD."id", OLD."status", NEW."status";
  END IF;
  IF (OLD."acceptedAt" IS NOT NULL AND NEW."acceptedAt" IS DISTINCT FROM OLD."acceptedAt")
     OR (OLD."acceptedById" IS NOT NULL AND NEW."acceptedById" IS DISTINCT FROM OLD."acceptedById")
     OR (OLD."rejectedReason" IS NOT NULL AND NEW."rejectedReason" IS DISTINCT FROM OLD."rejectedReason") THEN
    RAISE EXCEPTION 'immutable: estimate version % : acceptance/rejection details are already recorded', OLD."id";
  END IF;
  IF ((NEW."acceptedAt" IS DISTINCT FROM OLD."acceptedAt" OR NEW."acceptedById" IS DISTINCT FROM OLD."acceptedById")
      AND NEW."status" <> 'ACCEPTED')
     OR (NEW."rejectedReason" IS DISTINCT FROM OLD."rejectedReason" AND NEW."status" <> 'REJECTED') THEN
    RAISE EXCEPTION 'immutable: estimate version % : acceptance details go with ACCEPTED, the rejection reason with REJECTED', OLD."id";
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'acceptedAt' - 'acceptedById' - 'rejectedReason' - 'pdfAssetIds')
     <> (to_jsonb(OLD) - 'status' - 'acceptedAt' - 'acceptedById' - 'rejectedReason' - 'pdfAssetIds') THEN
    RAISE EXCEPTION 'immutable: estimate version % has been sent; only status, acceptance/rejection and PDF fields can change', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ─────────────────────────── Custody ───────────────────────────
-- Ledger design (decision 2026-11-28, ledger-money review of 20261128224538_phase0_schema_guards):
--   · CustodyTransaction is an append-only ledger. Rows are never deleted: a deleted row would free its
--     clientMutationId and an outbox retry of the same field mutation would then record it twice.
--   · A PENDING row (an engineer's SPEND waiting for review) may be edited in place — amount, category,
--     projectId, invoiceAssetId (invoice photo), note — or cancelled (PENDING → CANCELLED), or reviewed
--     (PENDING → APPROVED | REJECTED; REJECTED needs rejectReason). Review changes only status, reviewedById,
--     reviewedAt, rejectReason (and settlementId); cancelling only status, reviewedById, reviewedAt.
--   · A decided row (APPROVED, REJECTED, CANCELLED) is frozen; the only change is setting settlementId once.
--   · A mistake in an APPROVED row is corrected by a new row with reversesTxId = the original. The correction
--     keeps the original's account, type and amount, is inserted APPROVED (it is an accountant entry, not a
--     request; a PENDING correction that got rejected would use up the original's single correction slot,
--     reversesTxId being unique), and corrects an original that is not itself a correction (a correction of a
--     correction would be negated twice by the formula below; record a fresh transaction instead). At most one
--     correction per row (unique reversesTxId). A correction of an approved SPEND also needs the service to
--     post the negating ProjectCostEntry.
--   · Balance (CustodyAccount.balance is its projection, maintained by the service in the same transaction):
--       balance = Σ over status = 'APPROVED' of
--                   sign(type) × amount × (CASE WHEN "reversesTxId" IS NULL THEN 1 ELSE -1 END)
--       sign: ADVANCE +1, SPEND −1, RETURN −1, SETTLE 0 (closes a period; moves no cash)
--     i.e. advances − approved spends − returns, each correction subtracting its original's effect.
--   · Default status is PENDING (schema @default); accountant-recorded ADVANCE/RETURN rows are inserted APPROVED.
ALTER TABLE "CustodyTransaction" ADD CONSTRAINT custody_tx_rejected_has_reason
  CHECK ("status" <> 'REJECTED' OR "rejectReason" IS NOT NULL);

-- INSERT: correction rules. The original is APPROVED, hence frozen (amount/type/account/status), so it needs no lock;
-- concurrent corrections of one original collide on the unique reversesTxId.
CREATE OR REPLACE FUNCTION check_custody_tx_insert() RETURNS trigger AS $$
DECLARE
  ref_account  text;
  ref_type     text;
  ref_status   text;
  ref_amount   numeric;
  ref_reverses text;
BEGIN
  IF NEW."reversesTxId" IS NULL THEN RETURN NEW; END IF;
  IF NEW."status" <> 'APPROVED' THEN
    RAISE EXCEPTION 'immutable: custody correction % must be recorded as APPROVED (is %)', NEW."id", NEW."status";
  END IF;
  SELECT t."accountId", t."type", t."status", t."amount", t."reversesTxId"
    INTO ref_account, ref_type, ref_status, ref_amount, ref_reverses
  FROM "CustodyTransaction" t WHERE t."id" = NEW."reversesTxId";
  IF NOT FOUND THEN RETURN NEW; END IF; -- the FK (or the not-self CHECK) reports it
  IF ref_status <> 'APPROVED' THEN
    RAISE EXCEPTION 'immutable: custody correction % must correct an APPROVED transaction (% is %)',
      NEW."id", NEW."reversesTxId", ref_status;
  END IF;
  IF ref_reverses IS NOT NULL THEN
    RAISE EXCEPTION 'immutable: custody transaction % is itself a correction; it cannot be corrected (record a new transaction)',
      NEW."reversesTxId";
  END IF;
  IF ref_account <> NEW."accountId" OR ref_type <> NEW."type"::text OR ref_amount <> NEW."amount" THEN
    RAISE EXCEPTION 'immutable: custody correction % must keep the account, type and amount of %', NEW."id", NEW."reversesTxId";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER custody_tx_insert_guard
  BEFORE INSERT ON "CustodyTransaction"
  FOR EACH ROW EXECUTE FUNCTION check_custody_tx_insert();

-- UPDATE/DELETE (trigger custody_tx_guard): replaces the schema_guards rules (delete while PENDING, no in-place
-- edit, no cancel) with the design above. A no-op UPDATE is allowed.
CREATE OR REPLACE FUNCTION forbid_decided_custody_tx_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: custody transaction % cannot be deleted; cancel it while PENDING, or record a correction', OLD."id";
  END IF;
  IF to_jsonb(NEW) = to_jsonb(OLD) THEN RETURN NEW; END IF;
  IF OLD."settlementId" IS NOT NULL AND NEW."settlementId" IS DISTINCT FROM OLD."settlementId" THEN
    RAISE EXCEPTION 'immutable: custody transaction % is already settled', OLD."id";
  END IF;
  IF OLD."status" = 'PENDING' THEN
    IF NEW."status" = 'PENDING' THEN
      IF (to_jsonb(NEW) - 'amount' - 'category' - 'projectId' - 'invoiceAssetId' - 'note')
         <> (to_jsonb(OLD) - 'amount' - 'category' - 'projectId' - 'invoiceAssetId' - 'note') THEN
        RAISE EXCEPTION 'immutable: custody transaction % is PENDING; only amount, category, project, invoice photo and note can be edited', OLD."id";
      END IF;
      RETURN NEW;
    END IF;
    IF NEW."status" = 'CANCELLED' THEN
      IF (to_jsonb(NEW) - 'status' - 'reviewedById' - 'reviewedAt')
         <> (to_jsonb(OLD) - 'status' - 'reviewedById' - 'reviewedAt') THEN
        RAISE EXCEPTION 'immutable: custody transaction % : cancelling changes only status, reviewedById and reviewedAt', OLD."id";
      END IF;
      RETURN NEW;
    END IF;
    -- APPROVED | REJECTED
    IF (to_jsonb(NEW) - 'status' - 'reviewedById' - 'reviewedAt' - 'rejectReason' - 'settlementId')
       <> (to_jsonb(OLD) - 'status' - 'reviewedById' - 'reviewedAt' - 'rejectReason' - 'settlementId') THEN
      RAISE EXCEPTION 'immutable: custody transaction % : a review changes only status, reviewedById, reviewedAt, rejectReason and settlementId (edit the PENDING row first)', OLD."id";
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - 'settlementId') <> (to_jsonb(OLD) - 'settlementId') THEN
    RAISE EXCEPTION 'immutable: custody transaction % is %; only the settlement link can be set', OLD."id", OLD."status";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
