
-- CreateEnum
CREATE TYPE "PlanSource" AS ENUM ('INITIAL', 'CHANGE_ORDER', 'VARIANCE');

-- DropIndex
DROP INDEX "ChangeOrder_projectId_idx";

-- AlterTable
ALTER TABLE "ChangeOrder" ADD COLUMN     "clientDecidedById" TEXT,
ADD COLUMN     "clientDecisionChannel" "EstimateDecisionChannel",
ADD COLUMN     "editRevision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "rejectReason" TEXT,
ADD COLUMN     "submittedAt" TIMESTAMPTZ(6),
ADD COLUMN     "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "ChangeOrderLine" ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ContractorAssignment" ADD COLUMN     "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "note" TEXT;

-- AlterTable
ALTER TABLE "ContractorPayment" ADD COLUMN     "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "voidReason" TEXT,
ADD COLUMN     "voidedAt" TIMESTAMPTZ(6),
ADD COLUMN     "voidedById" TEXT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "lat" DROP NOT NULL,
ALTER COLUMN "lng" DROP NOT NULL;

-- AlterTable
ALTER TABLE "ProjectCostEntry" ADD COLUMN     "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "PurchaseRequest" ADD COLUMN     "decidedAt" TIMESTAMPTZ(6),
ADD COLUMN     "decisionNote" TEXT;

-- AlterTable
ALTER TABLE "PurchaseRequestLine" ADD COLUMN     "reason" TEXT;

-- AlterTable
ALTER TABLE "StockBalance" ADD COLUMN     "adjustedInTotal" DECIMAL(14,3) NOT NULL DEFAULT 0,
ADD COLUMN     "adjustedOutTotal" DECIMAL(14,3) NOT NULL DEFAULT 0,
ADD COLUMN     "returnedToSupplierTotal" DECIMAL(14,3) NOT NULL DEFAULT 0,
ADD COLUMN     "transferredInTotal" DECIMAL(14,3) NOT NULL DEFAULT 0,
ADD COLUMN     "transferredOutTotal" DECIMAL(14,3) NOT NULL DEFAULT 0,
ADD COLUMN     "writtenOffTotal" DECIMAL(14,3) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "clientSupplied" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "StockPlan" ADD COLUMN     "plannedUnitCost" DECIMAL(14,4);

-- AlterTable
ALTER TABLE "VarianceRequest" ADD COLUMN     "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "StockPlanRevision" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "source" "PlanSource" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "delta" DECIMAL(14,3) NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockPlanRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StockPlanRevision_planId_idx" ON "StockPlanRevision"("planId");

-- CreateIndex
CREATE UNIQUE INDEX "StockPlanRevision_source_sourceId_planId_key" ON "StockPlanRevision"("source", "sourceId", "planId");

-- CreateIndex
CREATE INDEX "ChangeOrder_projectId_status_idx" ON "ChangeOrder"("projectId", "status");

-- CreateIndex
CREATE INDEX "StockMovement_storeId_status_idx" ON "StockMovement"("storeId", "status");

-- AddForeignKey
ALTER TABLE "StockPlanRevision" ADD CONSTRAINT "StockPlanRevision_planId_fkey" FOREIGN KEY ("planId") REFERENCES "StockPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ═════════════════════════════ phase4_projects_inventory (20261129160000) ═════════════════════════════
-- docs/modules/05-projects-inventory.md, docs/plans/phase-4.md. Guards raise "immutable: …" (→ 423).

-- ── Project: geofence (nullable until the project starts), radius, one project per accepted version ──
ALTER TABLE "Project" ADD CONSTRAINT project_geofence_pair
  CHECK (("lat" IS NULL) = ("lng" IS NULL));
ALTER TABLE "Project" ADD CONSTRAINT project_geofence_required
  CHECK ("status" = 'PLANNED' OR "lat" IS NOT NULL);
ALTER TABLE "Project" ADD CONSTRAINT project_geofence_range
  CHECK ("lat" IS NULL OR ("lat" BETWEEN -90 AND 90 AND "lng" BETWEEN -180 AND 180));
ALTER TABLE "Project" ADD CONSTRAINT project_radius_range
  CHECK ("radiusM" BETWEEN 20 AND 1000);
CREATE UNIQUE INDEX project_accepted_version_unique ON "Project" ("acceptedVersionId")
  WHERE "acceptedVersionId" IS NOT NULL;

-- ── Stock plan ──
ALTER TABLE "StockPlan" ADD CONSTRAINT stock_plan_qty_non_negative
  CHECK ("plannedQty" >= 0 AND "revisedQty" >= 0 AND ("plannedUnitCost" IS NULL OR "plannedUnitCost" >= 0));
ALTER TABLE "StockPlanRevision" ADD CONSTRAINT stock_plan_revision_delta_non_zero CHECK ("delta" <> 0);

CREATE OR REPLACE FUNCTION forbid_insert_only_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'immutable: % rows are insert-only (% %); correct with a new row', TG_TABLE_NAME, TG_OP, OLD."id";
END $$ LANGUAGE plpgsql;

CREATE TRIGGER stock_plan_revision_insert_only
  BEFORE UPDATE OR DELETE ON "StockPlanRevision"
  FOR EACH ROW EXECUTE FUNCTION forbid_insert_only_change();

-- ProjectCostEntry is insert-only (was left to the services in the ledger-integrity migration). Reversals and
-- voids post a new row with the negative amount.
ALTER TABLE "ProjectCostEntry" ADD CONSTRAINT project_cost_entry_non_zero CHECK ("amount" <> 0);
CREATE TRIGGER project_cost_entry_insert_only
  BEFORE UPDATE OR DELETE ON "ProjectCostEntry"
  FOR EACH ROW EXECUTE FUNCTION forbid_insert_only_change();

-- ── Stock balance: per-type running totals, tied to onHand ──
ALTER TABLE "StockBalance" DROP CONSTRAINT stock_balance_totals_non_negative;
ALTER TABLE "StockBalance" ADD CONSTRAINT stock_balance_totals_non_negative
  CHECK ("receivedTotal" >= 0 AND "issuedTotal" >= 0 AND "returnedTotal" >= 0
         AND "returnedToSupplierTotal" >= 0 AND "transferredInTotal" >= 0 AND "transferredOutTotal" >= 0
         AND "writtenOffTotal" >= 0 AND "adjustedInTotal" >= 0 AND "adjustedOutTotal" >= 0);
ALTER TABLE "StockBalance" ADD CONSTRAINT stock_balance_on_hand_identity
  CHECK ("onHand" = "receivedTotal" + "transferredInTotal" + "returnedTotal" + "adjustedInTotal"
                    - "issuedTotal" - "returnedToSupplierTotal" - "transferredOutTotal" - "writtenOffTotal"
                    - "adjustedOutTotal");

-- ── Stock movement: required fields per type, costs, reversal rules, status lifecycle ──
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_reversal_posted
  CHECK ("type" <> 'REVERSAL' OR "status" = 'POSTED');
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_cost_non_negative
  CHECK (("unitCost" IS NULL OR "unitCost" >= 0) AND ("totalCost" IS NULL OR "totalCost" >= 0));
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_receipt_source
  CHECK ("type" <> 'RECEIPT' OR "supplierId" IS NOT NULL OR "clientSupplied");
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_client_supplied_receipt
  CHECK (NOT "clientSupplied" OR "type" = 'RECEIPT');
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_return_to_supplier_fields
  CHECK ("type" <> 'RETURN_TO_SUPPLIER' OR ("supplierId" IS NOT NULL AND NULLIF(btrim("reason"), '') IS NOT NULL));
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_worker_fields
  CHECK ("type" NOT IN ('ISSUE', 'RETURN_FROM_WORKER') OR "contractorId" IS NOT NULL
         OR NULLIF(btrim("reason"), '') IS NOT NULL);
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_reason_required
  CHECK ("type" NOT IN ('WRITE_OFF', 'ADJUST_IN', 'ADJUST_OUT', 'REVERSAL')
         OR NULLIF(btrim("reason"), '') IS NOT NULL);

-- Lifecycle: inserted POSTED or PENDING_APPROVAL; PENDING_APPROVAL → POSTED | REJECTED changing only status and
-- postedAt; POSTED and REJECTED rows are frozen; no row is ever deleted (a deleted row would free its
-- clientMutationId and a field retry would record the movement twice). Replaces the posted-only guard.
CREATE OR REPLACE FUNCTION forbid_posted_stock_movement_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" = 'REJECTED' THEN
      RAISE EXCEPTION 'immutable: stock movement % cannot be created REJECTED', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: stock movement % cannot be deleted; the ledger is append-only', OLD."id";
  END IF;
  IF OLD."status" = 'POSTED' THEN
    RAISE EXCEPTION 'immutable: stock movement % is posted; correct it with a REVERSAL movement', OLD."id";
  END IF;
  IF OLD."status" = 'REJECTED' THEN
    RAISE EXCEPTION 'immutable: stock movement % was rejected; record a new movement', OLD."id";
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'postedAt') <> (to_jsonb(OLD) - 'status' - 'postedAt') THEN
    RAISE EXCEPTION 'immutable: pending stock movement % : only its status can change (approve or reject)', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER stock_movement_posted_guard ON "StockMovement";
CREATE TRIGGER stock_movement_posted_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "StockMovement"
  FOR EACH ROW EXECUTE FUNCTION forbid_posted_stock_movement_change();

-- Ledger links: as in 20261128231720_phase0_ledger_integrity, plus a REVERSAL may not reverse a TRANSFER_IN
-- (that would strand its TRANSFER_OUT: goods received go back with a new transfer) or another REVERSAL.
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
    IF ref_type IN ('TRANSFER_IN', 'REVERSAL') THEN
      RAISE EXCEPTION 'immutable: movement % is a %; it cannot be reversed (transfer the goods back, or record a new movement)',
        NEW."reversesMovementId", ref_type;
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

-- ── Variance requests: decided ⇔ decidedAt/decidedById; frozen after the decision ──
ALTER TABLE "VarianceRequest" ADD CONSTRAINT variance_decision_fields
  CHECK (("status" = 'PENDING') = ("decidedAt" IS NULL) AND ("decidedAt" IS NULL) = ("decidedById" IS NULL));
ALTER TABLE "VarianceRequest" ADD CONSTRAINT variance_status_values
  CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED'));
ALTER TABLE "VarianceRequest" ADD CONSTRAINT variance_over_cost_non_negative
  CHECK ("overCost" IS NULL OR "overCost" >= 0);
ALTER TABLE "VarianceRequest" ADD CONSTRAINT variance_reason_required
  CHECK (NULLIF(btrim("reason"), '') IS NOT NULL);

CREATE OR REPLACE FUNCTION forbid_decided_request_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'PENDING' THEN
      RAISE EXCEPTION 'immutable: % % must be created PENDING', TG_TABLE_NAME, NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: % % cannot be deleted', TG_TABLE_NAME, OLD."id";
  END IF;
  IF OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'immutable: % % is %; the decision is final', TG_TABLE_NAME, OLD."id", OLD."status";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER variance_request_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "VarianceRequest"
  FOR EACH ROW EXECUTE FUNCTION forbid_decided_request_change();

-- ── Purchase requests: decision provenance, frozen after the decision (lines too) ──
ALTER TABLE "PurchaseRequest" ADD CONSTRAINT purchase_request_decision_fields
  CHECK (("status" = 'PENDING') = ("decidedAt" IS NULL) AND ("decidedAt" IS NULL) = ("decidedById" IS NULL));
ALTER TABLE "PurchaseRequestLine" ADD CONSTRAINT purchase_request_line_over_plan_reason
  CHECK (NOT "overPlan" OR NULLIF(btrim("reason"), '') IS NOT NULL);

CREATE TRIGGER purchase_request_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "PurchaseRequest"
  FOR EACH ROW EXECUTE FUNCTION forbid_decided_request_change();

CREATE OR REPLACE FUNCTION check_purchase_request_line() RETURNS trigger AS $$
DECLARE
  parent_status text;
  rid text := COALESCE(NEW."requestId", OLD."requestId");
BEGIN
  SELECT r."status"::text INTO parent_status FROM "PurchaseRequest" r WHERE r."id" = rid FOR NO KEY UPDATE;
  IF FOUND AND parent_status <> 'PENDING' THEN
    RAISE EXCEPTION 'immutable: purchase request % is %; its lines are final', rid, parent_status;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."requestId" <> OLD."requestId" THEN
    RAISE EXCEPTION 'immutable: a purchase request line cannot move to another request';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER purchase_request_line_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "PurchaseRequestLine"
  FOR EACH ROW EXECUTE FUNCTION check_purchase_request_line();

-- ── Change orders: decision provenance, freeze ──
ALTER TABLE "ChangeOrder" ADD CONSTRAINT change_order_submitted_at
  CHECK (("status" = 'DRAFT' AND "submittedAt" IS NULL)
         OR ("status" IN ('PENDING_CLIENT', 'APPROVED', 'REJECTED') AND "submittedAt" IS NOT NULL)
         OR "status" = 'CANCELLED');
ALTER TABLE "ChangeOrder" ADD CONSTRAINT change_order_client_decision
  CHECK (("status" IN ('APPROVED', 'REJECTED')) = ("clientDecisionAt" IS NOT NULL)
         AND ("clientDecisionAt" IS NULL) = ("clientDecisionChannel" IS NULL)
         AND ("clientDecisionAt" IS NULL) = ("clientDecidedById" IS NULL));
ALTER TABLE "ChangeOrder" ADD CONSTRAINT change_order_approved_at
  CHECK (("status" = 'APPROVED') = ("approvedAt" IS NOT NULL));
ALTER TABLE "ChangeOrder" ADD CONSTRAINT change_order_reject_reason_only_rejected
  CHECK ("rejectReason" IS NULL OR "status" = 'REJECTED');
ALTER TABLE "ChangeOrderLine" ADD CONSTRAINT change_order_line_values
  CHECK ("qtyDelta" <> 0 AND "unitPrice" >= 0);

-- ChangeOrder: inserted DRAFT; a DRAFT is editable and deletable; PENDING_CLIENT keeps its content (title, reason,
-- totals, supervision, number, project) and may move to DRAFT (withdrawn), APPROVED, REJECTED or CANCELLED;
-- APPROVED, REJECTED and CANCELLED orders are frozen.
CREATE OR REPLACE FUNCTION check_change_order() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'immutable: change order % must be created as DRAFT', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'immutable: change order % is %; only drafts can be deleted', OLD."id", OLD."status";
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."status" IN ('APPROVED', 'REJECTED', 'CANCELLED') THEN
    RAISE EXCEPTION 'immutable: change order % is %; it is final', OLD."id", OLD."status";
  END IF;
  IF OLD."status" = 'PENDING_CLIENT' THEN
    IF (to_jsonb(NEW) - 'status' - 'submittedAt' - 'approvedAt' - 'clientDecisionAt' - 'clientDecisionChannel'
          - 'clientDecidedById' - 'rejectReason' - 'updatedAt' - 'editRevision')
       <> (to_jsonb(OLD) - 'status' - 'submittedAt' - 'approvedAt' - 'clientDecisionAt' - 'clientDecisionChannel'
          - 'clientDecidedById' - 'rejectReason' - 'updatedAt' - 'editRevision') THEN
      RAISE EXCEPTION 'immutable: change order % is with the client; withdraw it to DRAFT to edit', OLD."id";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER change_order_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "ChangeOrder"
  FOR EACH ROW EXECUTE FUNCTION check_change_order();

-- ChangeOrderLine: written only while the order is DRAFT (a cascade from deleting a DRAFT order finds no parent).
CREATE OR REPLACE FUNCTION check_change_order_line() RETURNS trigger AS $$
DECLARE
  parent_status text;
  cid text := COALESCE(NEW."changeOrderId", OLD."changeOrderId");
BEGIN
  SELECT c."status"::text INTO parent_status FROM "ChangeOrder" c WHERE c."id" = cid FOR NO KEY UPDATE;
  IF FOUND AND parent_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'immutable: change order % is %; its lines are frozen', cid, parent_status;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."changeOrderId" <> OLD."changeOrderId" THEN
    RAISE EXCEPTION 'immutable: a change order line cannot move to another order';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER change_order_line_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "ChangeOrderLine"
  FOR EACH ROW EXECUTE FUNCTION check_change_order_line();

-- ── Contractors on site ──
ALTER TABLE "ContractorAssignment" ADD CONSTRAINT contractor_assignment_basis
  CHECK (("basis" IN ('PER_UNIT', 'DAILY') AND "agreedRate" IS NOT NULL)
         OR ("basis" = 'LUMPSUM' AND "agreedTotal" IS NOT NULL));
ALTER TABLE "ContractorAssignment" ADD CONSTRAINT contractor_assignment_amounts
  CHECK (("agreedRate" IS NULL OR "agreedRate" >= 0) AND ("agreedTotal" IS NULL OR "agreedTotal" >= 0));
ALTER TABLE "ContractorAssignment" ADD CONSTRAINT contractor_assignment_dates
  CHECK ("endedAt" IS NULL OR "startedAt" IS NULL OR "endedAt" >= "startedAt");

ALTER TABLE "ContractorPayment" ADD CONSTRAINT contractor_payment_void_fields
  CHECK (("voidedAt" IS NULL) = ("voidReason" IS NULL) AND ("voidedAt" IS NULL) = ("voidedById" IS NULL));

-- ContractorPayment: inserted unvoided; the only change is voiding it once (voidedAt, voidReason, voidedById);
-- never deleted. The service posts the negating ProjectCostEntry in the same transaction.
CREATE OR REPLACE FUNCTION check_contractor_payment() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."voidedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'immutable: contractor payment % cannot be created voided', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: contractor payment % cannot be deleted; void it with a reason', OLD."id";
  END IF;
  IF OLD."voidedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'immutable: contractor payment % is voided', OLD."id";
  END IF;
  IF (to_jsonb(NEW) - 'voidedAt' - 'voidReason' - 'voidedById') <> (to_jsonb(OLD) - 'voidedAt' - 'voidReason' - 'voidedById') THEN
    RAISE EXCEPTION 'immutable: contractor payment % : only voiding is allowed', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER contractor_payment_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "ContractorPayment"
  FOR EACH ROW EXECUTE FUNCTION check_contractor_payment();
