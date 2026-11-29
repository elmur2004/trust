-- DropForeignKey
ALTER TABLE "PayrollDispute" DROP CONSTRAINT "PayrollDispute_payslipId_fkey";

-- CreateIndex
CREATE INDEX "CatalogItem_unitId_idx" ON "CatalogItem"("unitId");

-- CreateIndex
CREATE INDEX "Material_baseUnitId_idx" ON "Material"("baseUnitId");

-- CreateIndex
CREATE INDEX "PortalLock_invoiceId_idx" ON "PortalLock"("invoiceId");

-- CreateIndex
CREATE INDEX "PurchaseRequestLine_materialId_idx" ON "PurchaseRequestLine"("materialId");

-- CreateIndex
CREATE INDEX "PurchaseRequestLine_unitId_idx" ON "PurchaseRequestLine"("unitId");

-- CreateIndex
CREATE INDEX "StockMovement_unitId_idx" ON "StockMovement"("unitId");

-- CreateIndex
CREATE INDEX "StockMovement_purchaseRequestId_idx" ON "StockMovement"("purchaseRequestId");

-- AddForeignKey
ALTER TABLE "Material" ADD CONSTRAINT "Material_baseUnitId_fkey" FOREIGN KEY ("baseUnitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogItem" ADD CONSTRAINT "CatalogItem_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_purchaseRequestId_fkey" FOREIGN KEY ("purchaseRequestId") REFERENCES "PurchaseRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseRequestLine" ADD CONSTRAINT "PurchaseRequestLine_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseRequestLine" ADD CONSTRAINT "PurchaseRequestLine_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollDispute" ADD CONSTRAINT "PayrollDispute_payslipId_fkey" FOREIGN KEY ("payslipId") REFERENCES "Payslip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PortalLock" ADD CONSTRAINT "PortalLock_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─────────────────────────────────────────────────────────────
-- Raw SQL (catalogued in prisma/sql/constraints.sql, section 20261128224538_phase0_schema_guards)
-- ─────────────────────────────────────────────────────────────
-- Guards raise "immutable: …" (SQLSTATE P0001); src/lib/http/problem.ts maps them to HTTP 423.
-- Lock mode: guards now read the parent row FOR NO KEY UPDATE (the hardening migration used FOR SHARE).
-- FOR SHARE deadlocked the normal "edit two children, then update the parent's totals" pattern: both
-- transactions got the share lock, then each waited for the other to release it. FOR NO KEY UPDATE makes
-- the second writer wait at its first child write instead, so writers of one parent are serialised. It does
-- not conflict with the FOR KEY SHARE locks taken by FK checks. Services should still touch the parent row
-- first (or lock it with SELECT … FOR NO KEY UPDATE) when they write several children.

-- ── CHECK constraints ──
-- A version with sentAt is in a post-send state (sending sets status = SENT and sentAt in one UPDATE).
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_sent_at_status
  CHECK ("sentAt" IS NULL OR "status" IN ('SENT', 'ACCEPTED', 'REJECTED', 'SUPERSEDED', 'EXPIRED'));

-- Only a TRANSFER_IN points at its counterpart, never at itself. A reversal never reverses itself.
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_counterpart_link
  CHECK ("counterpartMovementId" IS NULL OR ("type" = 'TRANSFER_IN' AND "counterpartMovementId" <> "id"));
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_reversal_not_self
  CHECK ("reversesMovementId" IS NULL OR "reversesMovementId" <> "id");

-- A VOID invoice carries its reason.
ALTER TABLE "Invoice" ADD CONSTRAINT invoice_void_has_reason
  CHECK ("status" <> 'VOID' OR "voidReason" IS NOT NULL);
-- Status follows paidAmount (Σ allocations of non-voided payments), so status and paidAmount are written in
-- the same UPDATE. VOID keeps whatever was paid (payment voids then reduce it). Credit notes (phase 7) may
-- relax this: an invoice settled by a credit note would be PAID with paidAmount < total.
ALTER TABLE "Invoice" ADD CONSTRAINT invoice_status_matches_paid_amount
  CHECK (CASE "status"
           WHEN 'DRAFT'          THEN "paidAmount" = 0
           WHEN 'ISSUED'         THEN "paidAmount" = 0
           WHEN 'PARTIALLY_PAID' THEN "paidAmount" > 0 AND "paidAmount" < "total"
           WHEN 'PAID'           THEN "paidAmount" = "total"
           ELSE TRUE
         END);

-- Voiding a client payment needs a reason; both columns are set together.
ALTER TABLE "ClientPayment" ADD CONSTRAINT client_payment_void_has_reason
  CHECK (("voidedAt" IS NULL) = ("voidReason" IS NULL));

-- A custody correction never reverses itself.
ALTER TABLE "CustodyTransaction" ADD CONSTRAINT custody_tx_reversal_not_self
  CHECK ("reversesTxId" IS NULL OR "reversesTxId" <> "id");

-- ─────────────────────────── Payroll ───────────────────────────
-- PayrollRun: LOCKED → LOCKED may change payoutDate (payout-date step, docs/modules/08-payroll.md) and
-- LOCKED → PAID may change status + payoutDate. Everything else on a LOCKED/PAID run stays frozen.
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
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- A run reaches LOCKED/PAID only through its lifecycle; it cannot be inserted that way.
CREATE OR REPLACE FUNCTION forbid_frozen_payroll_run_insert() RETURNS trigger AS $$
BEGIN
  IF NEW."status" IN ('LOCKED', 'PAID') THEN
    RAISE EXCEPTION 'immutable: payroll run % cannot be created as %; it must go through review and the dispute window', NEW."id", NEW."status";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER payroll_run_insert_guard
  BEFORE INSERT ON "PayrollRun"
  FOR EACH ROW EXECUTE FUNCTION forbid_frozen_payroll_run_insert();

-- Payslip: same body as the hardening migration, run row read FOR NO KEY UPDATE.
CREATE OR REPLACE FUNCTION forbid_locked_payslip_change() RETURNS trigger AS $$
DECLARE
  old_run_status text;
  new_run_status text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT r."status" INTO old_run_status FROM "PayrollRun" r WHERE r."id" = OLD."runId" FOR NO KEY UPDATE;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    SELECT r."status" INTO new_run_status FROM "PayrollRun" r WHERE r."id" = NEW."runId" FOR NO KEY UPDATE;
  END IF;
  IF old_run_status IN ('LOCKED', 'PAID') OR new_run_status IN ('LOCKED', 'PAID') THEN
    IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'pdfAssetId') = (to_jsonb(OLD) - 'pdfAssetId') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'immutable: payroll run is locked; payslip cannot be changed';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- PayslipLine: same body as the hardening migration, run row read FOR NO KEY UPDATE.
CREATE OR REPLACE FUNCTION forbid_locked_payroll_change() RETURNS trigger AS $$
DECLARE run_status text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT r."status" INTO run_status
    FROM "Payslip" p JOIN "PayrollRun" r ON r."id" = p."runId"
    WHERE p."id" = OLD."payslipId"
    FOR NO KEY UPDATE OF r;
    IF run_status IN ('LOCKED', 'PAID') THEN
      RAISE EXCEPTION 'immutable: payroll run is locked; payslip line cannot be changed';
    END IF;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    run_status := NULL;
    SELECT r."status" INTO run_status
    FROM "Payslip" p JOIN "PayrollRun" r ON r."id" = p."runId"
    WHERE p."id" = NEW."payslipId"
    FOR NO KEY UPDATE OF r;
    IF run_status IN ('LOCKED', 'PAID') THEN
      RAISE EXCEPTION 'immutable: payroll run is locked; payslip line cannot be changed';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ─────────────────────────── Estimates ───────────────────────────
-- Version row read FOR NO KEY UPDATE (otherwise the same as the hardening migration).
CREATE OR REPLACE FUNCTION assert_estimate_version_editable(version_id text) RETURNS void AS $$
DECLARE frozen boolean;
BEGIN
  IF version_id IS NULL THEN RETURN; END IF;
  SELECT (v."sentAt" IS NOT NULL OR v."status" IN ('SENT', 'ACCEPTED')) INTO frozen
  FROM "EstimateVersion" v WHERE v."id" = version_id
  FOR NO KEY UPDATE;
  -- NOT FOUND → the version is being deleted in this transaction (cascade from a draft); allow.
  IF frozen THEN
    RAISE EXCEPTION 'immutable: estimate version % has been sent; create a new version', version_id;
  END IF;
END $$ LANGUAGE plpgsql;

-- EstimateVersion header: once "sentAt" is set
--   · "sentAt" never changes (it cannot be cleared, so the version can never be unfrozen);
--   · "status" only moves forward: SENT → ACCEPTED | REJECTED | SUPERSEDED | EXPIRED,
--     ACCEPTED | REJECTED | EXPIRED → SUPERSEDED (a later version replaces it); never back to DRAFT/SENT;
--   · "acceptedAt"/"acceptedById" are set once, together with ACCEPTED; "rejectedReason" once, with REJECTED;
--   · "pdfAssetIds" (render cache of the frozen document) may change;
--   · every other column (totals, percentages, region, price date, terms, notes, validUntil, contentHash,
--     estimateId, versionNo, id, …) is frozen. contentHash is written in the same UPDATE that sets sentAt.
CREATE OR REPLACE FUNCTION forbid_sent_estimate_version_change() RETURNS trigger AS $$
BEGIN
  IF OLD."sentAt" IS NULL THEN RETURN NEW; END IF;
  IF NEW."sentAt" IS DISTINCT FROM OLD."sentAt" THEN
    RAISE EXCEPTION 'immutable: estimate version % has been sent; sentAt cannot change', OLD."id";
  END IF;
  IF NEW."status" <> OLD."status" AND NOT (
       (OLD."status" = 'SENT' AND NEW."status" IN ('ACCEPTED', 'REJECTED', 'SUPERSEDED', 'EXPIRED'))
    OR (OLD."status" IN ('ACCEPTED', 'REJECTED', 'EXPIRED') AND NEW."status" = 'SUPERSEDED')) THEN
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

CREATE TRIGGER estimate_version_sent_update_guard
  BEFORE UPDATE ON "EstimateVersion"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_estimate_version_change();

-- EstimateSection, EstimatePaymentTerm: never move to another version (not even between drafts).
CREATE OR REPLACE FUNCTION forbid_sent_estimate_child_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."versionId" IS DISTINCT FROM OLD."versionId" THEN
    RAISE EXCEPTION 'immutable: % % cannot move to another estimate version', TG_TABLE_NAME, OLD."id";
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') THEN PERFORM assert_estimate_version_editable(OLD."versionId"); END IF;
  IF TG_OP = 'INSERT' THEN PERFORM assert_estimate_version_editable(NEW."versionId"); END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- EstimateLine: never moves to another version; may move between sections of its own version only.
CREATE OR REPLACE FUNCTION forbid_sent_estimate_line_change() RETURNS trigger AS $$
DECLARE section_version text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."versionId" IS DISTINCT FROM OLD."versionId" THEN
    RAISE EXCEPTION 'immutable: estimate line % cannot move to another estimate version', OLD."id";
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') THEN PERFORM assert_estimate_version_editable(OLD."versionId"); END IF;
  IF TG_OP = 'INSERT' THEN PERFORM assert_estimate_version_editable(NEW."versionId"); END IF;
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW."sectionId" IS DISTINCT FROM OLD."sectionId") THEN
    -- Sections cannot change version (above), so this unlocked read stays valid until commit.
    SELECT s."versionId" INTO section_version FROM "EstimateSection" s WHERE s."id" = NEW."sectionId";
    IF FOUND AND section_version <> NEW."versionId" THEN
      RAISE EXCEPTION 'immutable: estimate line % : section % belongs to another version', NEW."id", NEW."sectionId";
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- EstimateLineComponent: never moves to another line.
CREATE OR REPLACE FUNCTION forbid_sent_estimate_component_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."lineId" IS DISTINCT FROM OLD."lineId" THEN
    RAISE EXCEPTION 'immutable: estimate line component % cannot move to another line', OLD."id";
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM assert_estimate_version_editable((SELECT l."versionId" FROM "EstimateLine" l WHERE l."id" = OLD."lineId"));
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM assert_estimate_version_editable((SELECT l."versionId" FROM "EstimateLine" l WHERE l."id" = NEW."lineId"));
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ─────────────────────────── Stock ledger ───────────────────────────
-- POSTED and REJECTED are final: no UPDATE, no DELETE. PENDING_APPROVAL rows stay updatable
-- (approve → POSTED, reject → REJECTED) and deletable.
CREATE OR REPLACE FUNCTION forbid_posted_stock_movement_change() RETURNS trigger AS $$
BEGIN
  IF OLD."status" IN ('POSTED', 'REJECTED') THEN
    RAISE EXCEPTION 'immutable: stock movement % is %; it cannot be changed or deleted (correct a POSTED movement with a REVERSAL)', OLD."id", OLD."status";
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Ledger links (INSERT, and UPDATE of a pending row that touches them):
--   · a REVERSAL reverses a POSTED movement with the same store, material and qtyBase (full reversal);
--   · a TRANSFER_IN pairs with a POSTED TRANSFER_OUT of the same material and qtyBase in another store.
-- Both referenced rows are POSTED, hence frozen, so the reads need no lock.
CREATE OR REPLACE FUNCTION check_stock_movement_links() RETURNS trigger AS $$
DECLARE
  ref_type     text;
  ref_status   text;
  ref_store    text;
  ref_material text;
  ref_qty      numeric;
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW."type" = OLD."type" AND NEW."storeId" = OLD."storeId" AND NEW."materialId" = OLD."materialId"
     AND NEW."qtyBase" = OLD."qtyBase"
     AND NEW."reversesMovementId" IS NOT DISTINCT FROM OLD."reversesMovementId"
     AND NEW."counterpartMovementId" IS NOT DISTINCT FROM OLD."counterpartMovementId" THEN
    RETURN NEW;
  END IF;
  IF NEW."reversesMovementId" IS NOT NULL THEN
    SELECT m."type", m."status", m."storeId", m."materialId", m."qtyBase"
      INTO ref_type, ref_status, ref_store, ref_material, ref_qty
    FROM "StockMovement" m WHERE m."id" = NEW."reversesMovementId";
    IF NOT FOUND OR ref_status <> 'POSTED' THEN
      RAISE EXCEPTION 'immutable: REVERSAL % must reverse a POSTED movement (% is %)',
        NEW."id", NEW."reversesMovementId", COALESCE(ref_status, 'missing');
    END IF;
    IF ref_store <> NEW."storeId" OR ref_material <> NEW."materialId" OR ref_qty <> NEW."qtyBase" THEN
      RAISE EXCEPTION 'immutable: REVERSAL % must match the store, material and qtyBase of movement %',
        NEW."id", NEW."reversesMovementId";
    END IF;
  END IF;
  IF NEW."counterpartMovementId" IS NOT NULL THEN
    SELECT m."type", m."status", m."storeId", m."materialId", m."qtyBase"
      INTO ref_type, ref_status, ref_store, ref_material, ref_qty
    FROM "StockMovement" m WHERE m."id" = NEW."counterpartMovementId";
    IF NOT FOUND OR ref_type <> 'TRANSFER_OUT' OR ref_status <> 'POSTED' THEN
      RAISE EXCEPTION 'immutable: TRANSFER_IN % must pair with a POSTED TRANSFER_OUT (% is % %)',
        NEW."id", NEW."counterpartMovementId", COALESCE(ref_status, 'missing'), COALESCE(ref_type, '');
    END IF;
    IF ref_material <> NEW."materialId" OR ref_qty <> NEW."qtyBase" OR ref_store = NEW."storeId" THEN
      RAISE EXCEPTION 'immutable: TRANSFER_IN % must match the material and qtyBase of TRANSFER_OUT % and use another store',
        NEW."id", NEW."counterpartMovementId";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER stock_movement_link_guard
  BEFORE INSERT OR UPDATE ON "StockMovement"
  FOR EACH ROW EXECUTE FUNCTION check_stock_movement_links();

-- ─────────────────────────── Client finance ───────────────────────────
-- Invoice: as in the hardening migration, plus: "voidReason" is written only when voiding and is frozen
-- once VOID; on a VOID invoice "paidAmount" may only decrease (voids of payments allocated before).
CREATE OR REPLACE FUNCTION forbid_issued_invoice_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'immutable: invoice % is %; only DRAFT invoices can be deleted', OLD."id", OLD."status";
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."status" <> 'DRAFT' THEN
    IF NEW."status" = 'DRAFT' THEN
      RAISE EXCEPTION 'immutable: invoice % is %; it cannot return to DRAFT', OLD."id", OLD."status";
    END IF;
    IF OLD."status" = 'VOID' THEN
      IF NEW."status" <> 'VOID' THEN
        RAISE EXCEPTION 'immutable: invoice % is VOID', OLD."id";
      END IF;
      IF NEW."voidReason" IS DISTINCT FROM OLD."voidReason" THEN
        RAISE EXCEPTION 'immutable: invoice % is VOID; its void reason cannot change', OLD."id";
      END IF;
      IF NEW."paidAmount" > OLD."paidAmount" THEN
        RAISE EXCEPTION 'immutable: invoice % is VOID; paidAmount can only decrease (payment voids)', OLD."id";
      END IF;
    ELSIF NEW."status" <> 'VOID' AND NEW."voidReason" IS DISTINCT FROM OLD."voidReason" THEN
      RAISE EXCEPTION 'immutable: invoice % : voidReason is written only when voiding', OLD."id";
    END IF;
    IF (to_jsonb(NEW) - 'status' - 'paidAmount' - 'voidReason' - 'pdfAssetId')
       <> (to_jsonb(OLD) - 'status' - 'paidAmount' - 'voidReason' - 'pdfAssetId') THEN
      RAISE EXCEPTION 'immutable: invoice % is issued; only status, payment and void fields can change', OLD."id";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- InvoiceLine: same body as the hardening migration, invoice row read FOR NO KEY UPDATE.
CREATE OR REPLACE FUNCTION forbid_issued_invoice_line_change() RETURNS trigger AS $$
DECLARE invoice_status text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT i."status" INTO invoice_status FROM "Invoice" i WHERE i."id" = OLD."invoiceId" FOR NO KEY UPDATE;
    IF invoice_status <> 'DRAFT' THEN
      RAISE EXCEPTION 'immutable: invoice % is %; its lines cannot change', OLD."invoiceId", invoice_status;
    END IF;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    invoice_status := NULL;
    SELECT i."status" INTO invoice_status FROM "Invoice" i WHERE i."id" = NEW."invoiceId" FOR NO KEY UPDATE;
    IF invoice_status <> 'DRAFT' THEN
      RAISE EXCEPTION 'immutable: invoice % is %; its lines cannot change', NEW."invoiceId", invoice_status;
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- PaymentAllocation (INSERT, or UPDATE that re-points it): the payment is not voided and the invoice is
-- ISSUED or PARTIALLY_PAID. Lock order payment → invoice, the same order as recording or voiding a payment.
CREATE OR REPLACE FUNCTION check_payment_allocation() RETURNS trigger AS $$
DECLARE
  payment_voided_at timestamptz;
  invoice_status    text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."paymentId" = OLD."paymentId" AND NEW."invoiceId" = OLD."invoiceId" THEN
    RETURN NEW;
  END IF;
  SELECT p."voidedAt" INTO payment_voided_at FROM "ClientPayment" p WHERE p."id" = NEW."paymentId" FOR NO KEY UPDATE;
  IF payment_voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'immutable: client payment % is void; it cannot be allocated', NEW."paymentId";
  END IF;
  SELECT i."status" INTO invoice_status FROM "Invoice" i WHERE i."id" = NEW."invoiceId" FOR NO KEY UPDATE;
  IF invoice_status NOT IN ('ISSUED', 'PARTIALLY_PAID') THEN
    RAISE EXCEPTION 'immutable: invoice % is %; payments can be allocated only to ISSUED or PARTIALLY_PAID invoices',
      NEW."invoiceId", invoice_status;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER payment_allocation_guard
  BEFORE INSERT OR UPDATE ON "PaymentAllocation"
  FOR EACH ROW EXECUTE FUNCTION check_payment_allocation();

-- ClientPayment: never deleted ("payments are never deleted"); the only UPDATE sets "voidedAt" + "voidReason"
-- once (CHECK client_payment_void_has_reason). A no-op UPDATE is allowed.
CREATE OR REPLACE FUNCTION forbid_client_payment_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: client payment % cannot be deleted; void it with a reason', OLD."id";
  END IF;
  IF to_jsonb(NEW) = to_jsonb(OLD) THEN RETURN NEW; END IF;
  IF OLD."voidedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'immutable: client payment % is void; it cannot be changed', OLD."id";
  END IF;
  IF NEW."voidedAt" IS NULL
     OR (to_jsonb(NEW) - 'voidedAt' - 'voidReason') <> (to_jsonb(OLD) - 'voidedAt' - 'voidReason') THEN
    RAISE EXCEPTION 'immutable: client payment % : the only allowed change is voiding it (voidedAt + voidReason)', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER client_payment_guard
  BEFORE UPDATE OR DELETE ON "ClientPayment"
  FOR EACH ROW EXECUTE FUNCTION forbid_client_payment_change();

-- ─────────────────────────── Custody ───────────────────────────
-- CustodyTransaction (append-only ledger; corrections are new rows with "reversesTxId"):
--   · DELETE only while PENDING;
--   · PENDING → APPROVED | REJECTED may change only status, "reviewedById", "reviewedAt", "rejectReason"
--     and "settlementId"; a PENDING row is not edited in place (delete and re-record it);
--   · a decided row (APPROVED/REJECTED/CANCELLED) may only get "settlementId" set once.
-- A no-op UPDATE is allowed.
CREATE OR REPLACE FUNCTION forbid_decided_custody_tx_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" <> 'PENDING' THEN
      RAISE EXCEPTION 'immutable: custody transaction % is %; it cannot be deleted, record a correcting transaction', OLD."id", OLD."status";
    END IF;
    RETURN OLD;
  END IF;
  IF to_jsonb(NEW) = to_jsonb(OLD) THEN RETURN NEW; END IF;
  IF OLD."settlementId" IS NOT NULL AND NEW."settlementId" IS DISTINCT FROM OLD."settlementId" THEN
    RAISE EXCEPTION 'immutable: custody transaction % is already settled', OLD."id";
  END IF;
  IF OLD."status" = 'PENDING' THEN
    IF NEW."status" NOT IN ('APPROVED', 'REJECTED')
       OR (to_jsonb(NEW) - 'status' - 'reviewedById' - 'reviewedAt' - 'rejectReason' - 'settlementId')
          <> (to_jsonb(OLD) - 'status' - 'reviewedById' - 'reviewedAt' - 'rejectReason' - 'settlementId') THEN
      RAISE EXCEPTION 'immutable: custody transaction % is PENDING; the only allowed change is its review (APPROVED or REJECTED)', OLD."id";
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - 'settlementId') <> (to_jsonb(OLD) - 'settlementId') THEN
    RAISE EXCEPTION 'immutable: custody transaction % is %; only the settlement link can be set', OLD."id", OLD."status";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER custody_tx_guard
  BEFORE UPDATE OR DELETE ON "CustodyTransaction"
  FOR EACH ROW EXECUTE FUNCTION forbid_decided_custody_tx_change();
