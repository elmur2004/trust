
-- DropIndex
DROP INDEX "Project_acceptedVersionId_idx";

-- DropIndex
DROP INDEX "ProjectCostEntry_source_sourceId_key";

-- AlterTable
ALTER TABLE "ProjectCostEntry" ADD COLUMN     "reversesEntryId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "ProjectCostEntry_reversesEntryId_key" ON "ProjectCostEntry"("reversesEntryId");

-- CreateIndex
CREATE INDEX "ProjectCostEntry_source_sourceId_idx" ON "ProjectCostEntry"("source", "sourceId");

-- AddForeignKey
ALTER TABLE "ProjectCostEntry" ADD CONSTRAINT "ProjectCostEntry_reversesEntryId_fkey" FOREIGN KEY ("reversesEntryId") REFERENCES "ProjectCostEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ═════════════════════════════ phase4_ledger_guards (20261129161000) ═════════════════════════════
-- Follow-up to 20261129160000_phase4_projects_inventory (schema-guardian review, 2026-11-29).

-- ── ProjectCostEntry: one original per (source, sourceId); a cancelling entry points at it ──
CREATE UNIQUE INDEX project_cost_entry_source_unique ON "ProjectCostEntry" ("source", "sourceId")
  WHERE "reversesEntryId" IS NULL;
ALTER TABLE "ProjectCostEntry" ADD CONSTRAINT project_cost_entry_reversal_not_self
  CHECK ("reversesEntryId" IS NULL OR "reversesEntryId" <> "id");

-- A cancelling entry repeats the original's project, source and sourceId with the opposite amount, and cancels an
-- original (not another cancelling entry). The original is insert-only, so it needs no lock; two cancellations of
-- one original collide on the unique reversesEntryId.
CREATE OR REPLACE FUNCTION check_cost_entry_reversal() RETURNS trigger AS $$
DECLARE
  o RECORD;
BEGIN
  IF NEW."reversesEntryId" IS NULL THEN RETURN NEW; END IF;
  SELECT e."projectId", e."source", e."sourceId", e."amount", e."reversesEntryId"
    INTO o FROM "ProjectCostEntry" e WHERE e."id" = NEW."reversesEntryId";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'immutable: cost entry % cancels a missing entry %', NEW."id", NEW."reversesEntryId";
  END IF;
  IF o."reversesEntryId" IS NOT NULL THEN
    RAISE EXCEPTION 'immutable: cost entry % cannot cancel a cancelling entry', NEW."id";
  END IF;
  IF o."projectId" <> NEW."projectId" OR o."source" <> NEW."source" OR o."sourceId" <> NEW."sourceId"
     OR o."amount" <> -NEW."amount" THEN
    RAISE EXCEPTION 'immutable: cost entry % must repeat the project, source and sourceId of % with the opposite amount',
      NEW."id", NEW."reversesEntryId";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER project_cost_entry_reversal_guard
  BEFORE INSERT ON "ProjectCostEntry"
  FOR EACH ROW EXECUTE FUNCTION check_cost_entry_reversal();

-- ── Stock plan: changes only through StockPlanRevision ──
-- StockPlan rows are inserted at 0/0; inserting a revision moves revisedQty by its delta (and plannedQty for
-- INITIAL) from an AFTER INSERT trigger. Direct changes of the quantities are refused (pg_trigger_depth() = 1
-- means the UPDATE came from a statement, not from the revision trigger). The non-negative CHECK still applies:
-- a change order removing more than the plan is clamped by the service before the revision is written.
CREATE OR REPLACE FUNCTION guard_stock_plan_qty() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."plannedQty" <> 0 OR NEW."revisedQty" <> 0 THEN
      RAISE EXCEPTION 'immutable: stock plan % starts at 0; quantities come from StockPlanRevision rows', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: stock plan % cannot be deleted; reduce it with a revision', OLD."id";
  END IF;
  IF (NEW."plannedQty" <> OLD."plannedQty" OR NEW."revisedQty" <> OLD."revisedQty") AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'immutable: stock plan % : quantities change only through StockPlanRevision', OLD."id";
  END IF;
  IF NEW."projectId" <> OLD."projectId" OR NEW."materialId" <> OLD."materialId" THEN
    RAISE EXCEPTION 'immutable: stock plan % cannot move to another project or material', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER stock_plan_qty_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "StockPlan"
  FOR EACH ROW EXECUTE FUNCTION guard_stock_plan_qty();

CREATE OR REPLACE FUNCTION apply_stock_plan_revision() RETURNS trigger AS $$
BEGIN
  UPDATE "StockPlan"
     SET "revisedQty" = "revisedQty" + NEW."delta",
         "plannedQty" = "plannedQty" + CASE WHEN NEW."source" = 'INITIAL' THEN NEW."delta" ELSE 0 END,
         "updatedAt" = now()
   WHERE "id" = NEW."planId";
  RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER stock_plan_revision_apply
  AFTER INSERT ON "StockPlanRevision"
  FOR EACH ROW EXECUTE FUNCTION apply_stock_plan_revision();

-- ── Stock movement: a TRANSFER_IN is created pending (the destination confirms it); client-supplied costs 0 ──
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_client_supplied_free
  CHECK (NOT "clientSupplied" OR (COALESCE("unitCost", 0) = 0 AND COALESCE("totalCost", 0) = 0));

CREATE OR REPLACE FUNCTION forbid_posted_stock_movement_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" = 'REJECTED' THEN
      RAISE EXCEPTION 'immutable: stock movement % cannot be created REJECTED', NEW."id";
    END IF;
    IF NEW."type" = 'TRANSFER_IN' AND NEW."status" <> 'PENDING_APPROVAL' THEN
      RAISE EXCEPTION 'immutable: TRANSFER_IN % must be created PENDING_APPROVAL; the receiving store confirms it', NEW."id";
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

-- ── Variance and purchase requests: while PENDING only the decision columns change ──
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
  IF (to_jsonb(NEW) - 'status' - 'decidedById' - 'decidedAt' - 'decisionNote')
     <> (to_jsonb(OLD) - 'status' - 'decidedById' - 'decidedAt' - 'decisionNote') THEN
    RAISE EXCEPTION 'immutable: pending % % : only the decision can be recorded', TG_TABLE_NAME, OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- A variance belongs to a pending incoming movement; at commit its status matches the movement's:
-- PENDING ⇔ PENDING_APPROVAL, APPROVED ⇔ POSTED, REJECTED ⇔ REJECTED (deferred, checked from both sides).
CREATE OR REPLACE FUNCTION check_variance_insert() RETURNS trigger AS $$
DECLARE
  m_type text;
  m_status text;
BEGIN
  SELECT m."type"::text, m."status"::text INTO m_type, m_status FROM "StockMovement" m WHERE m."id" = NEW."movementId";
  IF NOT FOUND OR m_status <> 'PENDING_APPROVAL' OR m_type NOT IN ('RECEIPT', 'TRANSFER_IN') THEN
    RAISE EXCEPTION 'immutable: variance % must belong to a pending RECEIPT or TRANSFER_IN (% is % %)',
      NEW."id", NEW."movementId", COALESCE(m_status, 'missing'), COALESCE(m_type, '');
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER variance_request_insert_guard
  BEFORE INSERT ON "VarianceRequest"
  FOR EACH ROW EXECUTE FUNCTION check_variance_insert();

CREATE OR REPLACE FUNCTION check_variance_movement_sync() RETURNS trigger AS $$
DECLARE
  v_status text;
  m_status text;
  mid text;
BEGIN
  IF TG_TABLE_NAME = 'VarianceRequest' THEN
    mid := NEW."movementId";
  ELSE
    mid := NEW."id";
  END IF;
  SELECT v."status"::text INTO v_status FROM "VarianceRequest" v WHERE v."movementId" = mid;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT m."status"::text INTO m_status FROM "StockMovement" m WHERE m."id" = mid;
  IF NOT ((v_status = 'PENDING' AND m_status = 'PENDING_APPROVAL')
          OR (v_status = 'APPROVED' AND m_status = 'POSTED')
          OR (v_status = 'REJECTED' AND m_status = 'REJECTED')) THEN
    RAISE EXCEPTION 'immutable: variance of movement % is % but the movement is %', mid, v_status, m_status;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER variance_movement_sync
  AFTER INSERT OR UPDATE ON "VarianceRequest"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_variance_movement_sync();
CREATE CONSTRAINT TRIGGER movement_variance_sync
  AFTER UPDATE OF "status" ON "StockMovement"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_variance_movement_sync();

-- ── Change orders: status transitions; submittedAt frozen while with the client; total = subtotal + supervision ──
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
  IF OLD."status" = 'DRAFT' AND NEW."status" NOT IN ('DRAFT', 'PENDING_CLIENT', 'CANCELLED') THEN
    RAISE EXCEPTION 'immutable: change order % : a draft goes to the client before it can be %', OLD."id", NEW."status";
  END IF;
  IF OLD."status" = 'PENDING_CLIENT' THEN
    IF (to_jsonb(NEW) - 'status' - 'submittedAt' - 'approvedAt' - 'clientDecisionAt' - 'clientDecisionChannel'
          - 'clientDecidedById' - 'rejectReason' - 'updatedAt' - 'editRevision')
       <> (to_jsonb(OLD) - 'status' - 'submittedAt' - 'approvedAt' - 'clientDecisionAt' - 'clientDecisionChannel'
          - 'clientDecidedById' - 'rejectReason' - 'updatedAt' - 'editRevision') THEN
      RAISE EXCEPTION 'immutable: change order % is with the client; withdraw it to DRAFT to edit', OLD."id";
    END IF;
    IF NEW."status" <> 'DRAFT' AND NEW."submittedAt" IS DISTINCT FROM OLD."submittedAt" THEN
      RAISE EXCEPTION 'immutable: change order % : submittedAt is fixed while with the client', OLD."id";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

ALTER TABLE "ChangeOrder" ADD CONSTRAINT change_order_total_formula
  CHECK ("total" = "subtotal" + round("subtotal" * "supervisionPct" / 100, 2));

-- ── Contractor payment: a blank void reason is no reason ──
ALTER TABLE "ContractorPayment" DROP CONSTRAINT contractor_payment_void_fields;
ALTER TABLE "ContractorPayment" ADD CONSTRAINT contractor_payment_void_fields
  CHECK (("voidedAt" IS NULL) = ("voidReason" IS NULL) AND ("voidedAt" IS NULL) = ("voidedById" IS NULL)
         AND ("voidReason" IS NULL OR NULLIF(btrim("voidReason"), '') IS NOT NULL));
