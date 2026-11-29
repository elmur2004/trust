-- DropForeignKey
ALTER TABLE "EstimateVersion" DROP CONSTRAINT "EstimateVersion_estimateId_fkey";

-- DropForeignKey
ALTER TABLE "InvoiceLine" DROP CONSTRAINT "InvoiceLine_invoiceId_fkey";

-- DropForeignKey
ALTER TABLE "Payslip" DROP CONSTRAINT "Payslip_runId_fkey";

-- DropForeignKey
ALTER TABLE "PayslipLine" DROP CONSTRAINT "PayslipLine_payslipId_fkey";

-- DropIndex
DROP INDEX "SalaryHistory_employeeId_effectiveFrom_idx";

-- AlterTable
ALTER TABLE "ContractorWorkLog" ADD COLUMN     "capturedAt" TIMESTAMPTZ(6),
ADD COLUMN     "clientMutationId" TEXT;

-- AlterTable
ALTER TABLE "CustodyTransaction" ADD COLUMN     "reversesTxId" TEXT;

-- AlterTable
ALTER TABLE "DailyReport" ADD COLUMN     "capturedAt" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "Estimate" ALTER COLUMN "areaM2" SET DATA TYPE DECIMAL(14,3);

-- AlterTable
ALTER TABLE "EstimateLineComponent" ADD COLUMN     "materialNameSnapshotAr" TEXT NOT NULL,
ADD COLUMN     "unitSnapshot" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "billToAddressSnapshot" TEXT,
ADD COLUMN     "billToNameSnapshot" TEXT,
ADD COLUMN     "billToPhoneSnapshot" TEXT;

-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "capturedAt" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "PayrollDispute" ADD COLUMN     "capturedAt" TIMESTAMPTZ(6),
ADD COLUMN     "clientMutationId" TEXT;

-- AlterTable
ALTER TABLE "Payslip" ADD COLUMN     "employeeCodeSnapshot" TEXT NOT NULL,
ADD COLUMN     "employeeNameSnapshot" TEXT NOT NULL,
ADD COLUMN     "jobTitleSnapshot" TEXT;

-- AlterTable
ALTER TABLE "PayslipLine" ALTER COLUMN "qty" SET DATA TYPE DECIMAL(14,3);

-- AlterTable
ALTER TABLE "PurchaseRequest" ADD COLUMN     "capturedAt" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "capturedAt" TIMESTAMPTZ(6);

-- CreateIndex
CREATE INDEX "CatalogItem_supplierId_idx" ON "CatalogItem"("supplierId");

-- CreateIndex
CREATE INDEX "ChangeOrder_projectId_idx" ON "ChangeOrder"("projectId");

-- CreateIndex
CREATE INDEX "ChangeOrderLine_changeOrderId_idx" ON "ChangeOrderLine"("changeOrderId");

-- CreateIndex
CREATE INDEX "ChangeOrderLine_estimateLineId_idx" ON "ChangeOrderLine"("estimateLineId");

-- CreateIndex
CREATE INDEX "Client_ownerUserId_nextActionAt_idx" ON "Client"("ownerUserId", "nextActionAt");

-- CreateIndex
CREATE INDEX "Client_regionId_idx" ON "Client"("regionId");

-- CreateIndex
CREATE INDEX "ClientPayment_clientId_receivedAt_idx" ON "ClientPayment"("clientId", "receivedAt");

-- CreateIndex
CREATE INDEX "ContractorAssignment_projectId_idx" ON "ContractorAssignment"("projectId");

-- CreateIndex
CREATE INDEX "ContractorAssignment_contractorId_idx" ON "ContractorAssignment"("contractorId");

-- CreateIndex
CREATE INDEX "ContractorPayment_projectId_paidAt_idx" ON "ContractorPayment"("projectId", "paidAt");

-- CreateIndex
CREATE INDEX "ContractorPayment_contractorId_idx" ON "ContractorPayment"("contractorId");

-- CreateIndex
CREATE UNIQUE INDEX "ContractorWorkLog_clientMutationId_key" ON "ContractorWorkLog"("clientMutationId");

-- CreateIndex
CREATE INDEX "ContractorWorkLog_projectId_workDate_idx" ON "ContractorWorkLog"("projectId", "workDate");

-- CreateIndex
CREATE INDEX "ContractorWorkLog_contractorId_idx" ON "ContractorWorkLog"("contractorId");

-- CreateIndex
CREATE INDEX "ConversationMember_userId_idx" ON "ConversationMember"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CustodyTransaction_reversesTxId_key" ON "CustodyTransaction"("reversesTxId");

-- CreateIndex
CREATE INDEX "CustodyTransaction_status_occurredAt_idx" ON "CustodyTransaction"("status", "occurredAt");

-- CreateIndex
CREATE INDEX "CustodyTransaction_projectId_idx" ON "CustodyTransaction"("projectId");

-- CreateIndex
CREATE INDEX "Employee_scheduleId_idx" ON "Employee"("scheduleId");

-- CreateIndex
CREATE INDEX "EstimateLine_sectionId_idx" ON "EstimateLine"("sectionId");

-- CreateIndex
CREATE INDEX "EstimateLine_catalogItemId_idx" ON "EstimateLine"("catalogItemId");

-- CreateIndex
CREATE INDEX "EstimateLine_contractorId_idx" ON "EstimateLine"("contractorId");

-- CreateIndex
CREATE INDEX "EstimateLineComponent_lineId_idx" ON "EstimateLineComponent"("lineId");

-- CreateIndex
CREATE INDEX "EstimateLineComponent_materialId_idx" ON "EstimateLineComponent"("materialId");

-- CreateIndex
CREATE INDEX "EstimatePaymentTerm_versionId_idx" ON "EstimatePaymentTerm"("versionId");

-- CreateIndex
CREATE INDEX "EstimateSection_versionId_idx" ON "EstimateSection"("versionId");

-- CreateIndex
CREATE INDEX "EstimateVersion_status_idx" ON "EstimateVersion"("status");

-- CreateIndex
CREATE INDEX "EstimateVersion_regionId_idx" ON "EstimateVersion"("regionId");

-- CreateIndex
CREATE INDEX "FingerprintRow_importId_idx" ON "FingerprintRow"("importId");

-- CreateIndex
CREATE INDEX "FingerprintRow_employeeId_idx" ON "FingerprintRow"("employeeId");

-- CreateIndex
CREATE INDEX "GeofenceCheck_sessionId_idx" ON "GeofenceCheck"("sessionId");

-- CreateIndex
CREATE INDEX "Invoice_status_dueDate_idx" ON "Invoice"("status", "dueDate");

-- CreateIndex
CREATE INDEX "Invoice_milestoneId_idx" ON "Invoice"("milestoneId");

-- CreateIndex
CREATE INDEX "Invoice_quotationId_idx" ON "Invoice"("quotationId");

-- CreateIndex
CREATE INDEX "InvoiceLine_invoiceId_idx" ON "InvoiceLine"("invoiceId");

-- CreateIndex
CREATE INDEX "ItemBundle_childItemId_idx" ON "ItemBundle"("childItemId");

-- CreateIndex
CREATE INDEX "ItemCategory_parentId_idx" ON "ItemCategory"("parentId");

-- CreateIndex
CREATE INDEX "ItemComponent_materialId_idx" ON "ItemComponent"("materialId");

-- CreateIndex
CREATE INDEX "LaborRate_regionId_idx" ON "LaborRate"("regionId");

-- CreateIndex
CREATE INDEX "LaborRate_contractorId_idx" ON "LaborRate"("contractorId");

-- CreateIndex
CREATE INDEX "LeaveRecord_employeeId_from_idx" ON "LeaveRecord"("employeeId", "from");

-- CreateIndex
CREATE INDEX "MaterialPrice_regionId_idx" ON "MaterialPrice"("regionId");

-- CreateIndex
CREATE INDEX "MaterialPrice_supplierId_idx" ON "MaterialPrice"("supplierId");

-- CreateIndex
CREATE INDEX "MediaAsset_taskId_idx" ON "MediaAsset"("taskId");

-- CreateIndex
CREATE INDEX "MediaAsset_dailyReportId_idx" ON "MediaAsset"("dailyReportId");

-- CreateIndex
CREATE INDEX "MediaAsset_stockMovementId_idx" ON "MediaAsset"("stockMovementId");

-- CreateIndex
CREATE INDEX "MediaAsset_attendanceSessionId_idx" ON "MediaAsset"("attendanceSessionId");

-- CreateIndex
CREATE INDEX "MediaAsset_pingId_idx" ON "MediaAsset"("pingId");

-- CreateIndex
CREATE INDEX "MediaAsset_morningStatusId_idx" ON "MediaAsset"("morningStatusId");

-- CreateIndex
CREATE INDEX "MediaAsset_messageId_idx" ON "MediaAsset"("messageId");

-- CreateIndex
CREATE INDEX "MediaAsset_siteVisitId_idx" ON "MediaAsset"("siteVisitId");

-- CreateIndex
CREATE INDEX "Message_authorId_idx" ON "Message"("authorId");

-- CreateIndex
CREATE INDEX "OvertimeRequest_employeeId_workDate_idx" ON "OvertimeRequest"("employeeId", "workDate");

-- CreateIndex
CREATE INDEX "OvertimeRequest_status_workDate_idx" ON "OvertimeRequest"("status", "workDate");

-- CreateIndex
CREATE INDEX "PaymentAllocation_invoiceId_idx" ON "PaymentAllocation"("invoiceId");

-- CreateIndex
CREATE INDEX "PaymentMilestone_projectId_idx" ON "PaymentMilestone"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollDispute_clientMutationId_key" ON "PayrollDispute"("clientMutationId");

-- CreateIndex
CREATE INDEX "PayrollDispute_payslipId_idx" ON "PayrollDispute"("payslipId");

-- CreateIndex
CREATE INDEX "PayrollDispute_payslipLineId_idx" ON "PayrollDispute"("payslipLineId");

-- CreateIndex
CREATE INDEX "PayrollDispute_status_idx" ON "PayrollDispute"("status");

-- CreateIndex
CREATE INDEX "PayrollRun_policyVersionId_idx" ON "PayrollRun"("policyVersionId");

-- CreateIndex
CREATE INDEX "Payslip_employeeId_idx" ON "Payslip"("employeeId");

-- CreateIndex
CREATE INDEX "PayslipLine_payslipId_idx" ON "PayslipLine"("payslipId");

-- CreateIndex
CREATE INDEX "Project_clientId_idx" ON "Project"("clientId");

-- CreateIndex
CREATE INDEX "Project_estimateId_idx" ON "Project"("estimateId");

-- CreateIndex
CREATE INDEX "Project_acceptedVersionId_idx" ON "Project"("acceptedVersionId");

-- CreateIndex
CREATE INDEX "Project_regionId_idx" ON "Project"("regionId");

-- CreateIndex
CREATE INDEX "PurchaseInvoice_supplierId_idx" ON "PurchaseInvoice"("supplierId");

-- CreateIndex
CREATE INDEX "PurchaseRequest_projectId_status_idx" ON "PurchaseRequest"("projectId", "status");

-- CreateIndex
CREATE INDEX "PurchaseRequestLine_requestId_idx" ON "PurchaseRequestLine"("requestId");

-- CreateIndex
CREATE INDEX "Quotation_clientId_idx" ON "Quotation"("clientId");

-- CreateIndex
CREATE INDEX "Quotation_status_validUntil_idx" ON "Quotation"("status", "validUntil");

-- CreateIndex
CREATE INDEX "QuotationLine_quotationId_idx" ON "QuotationLine"("quotationId");

-- CreateIndex
CREATE INDEX "QuotationLine_serviceId_idx" ON "QuotationLine"("serviceId");

-- CreateIndex
CREATE UNIQUE INDEX "SalaryHistory_employeeId_effectiveFrom_key" ON "SalaryHistory"("employeeId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "SiteVisit_clientId_idx" ON "SiteVisit"("clientId");

-- CreateIndex
CREATE INDEX "SiteVisit_engineerId_scheduledAt_idx" ON "SiteVisit"("engineerId", "scheduledAt");

-- CreateIndex
CREATE INDEX "StockBalance_materialId_idx" ON "StockBalance"("materialId");

-- CreateIndex
CREATE INDEX "StockMovement_materialId_idx" ON "StockMovement"("materialId");

-- CreateIndex
CREATE INDEX "StockMovement_status_idx" ON "StockMovement"("status");

-- CreateIndex
CREATE INDEX "StockMovement_supplierId_idx" ON "StockMovement"("supplierId");

-- CreateIndex
CREATE INDEX "StockMovement_contractorId_idx" ON "StockMovement"("contractorId");

-- CreateIndex
CREATE INDEX "StockMovement_purchaseInvoiceId_idx" ON "StockMovement"("purchaseInvoiceId");

-- CreateIndex
CREATE INDEX "StockPlan_materialId_idx" ON "StockPlan"("materialId");

-- CreateIndex
CREATE INDEX "StockPlan_changeOrderId_idx" ON "StockPlan"("changeOrderId");

-- CreateIndex
CREATE INDEX "Task_estimateLineId_idx" ON "Task"("estimateLineId");

-- CreateIndex
CREATE INDEX "Task_dailyReportId_idx" ON "Task"("dailyReportId");

-- CreateIndex
CREATE INDEX "VarianceRequest_status_idx" ON "VarianceRequest"("status");

-- CreateIndex
CREATE INDEX "passkey_credentialID_idx" ON "passkey"("credentialID");

-- CreateIndex
CREATE INDEX "verification_identifier_idx" ON "verification"("identifier");

-- AddForeignKey
ALTER TABLE "EstimateVersion" ADD CONSTRAINT "EstimateVersion_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "Estimate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateLineComponent" ADD CONSTRAINT "EstimateLineComponent_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_counterpartMovementId_fkey" FOREIGN KEY ("counterpartMovementId") REFERENCES "StockMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_reversesMovementId_fkey" FOREIGN KEY ("reversesMovementId") REFERENCES "StockMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PayrollRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayslipLine" ADD CONSTRAINT "PayslipLine_payslipId_fkey" FOREIGN KEY ("payslipId") REFERENCES "Payslip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustodyTransaction" ADD CONSTRAINT "CustodyTransaction_reversesTxId_fkey" FOREIGN KEY ("reversesTxId") REFERENCES "CustodyTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─────────────────────────────────────────────────────────────
-- Raw SQL (catalogued in prisma/sql/constraints.sql, section 20261128215224_phase0_schema_hardening)
-- ─────────────────────────────────────────────────────────────
-- Error messages raised by the guards below start with "immutable:" so src/lib/errors.ts can map them.
-- Row triggers do not fire on TRUNCATE: test cleanup must TRUNCATE (… CASCADE), not DELETE.

-- ── CHECK: positive quantities and amounts ──
ALTER TABLE "ContractorPayment"   ADD CONSTRAINT contractor_payment_positive        CHECK ("amount" > 0);
ALTER TABLE "PurchaseRequestLine" ADD CONSTRAINT purchase_request_line_qty_positive CHECK ("qty" > 0);
ALTER TABLE "VarianceRequest"     ADD CONSTRAINT variance_over_qty_positive         CHECK ("overQty" > 0);
ALTER TABLE "InvoiceLine"         ADD CONSTRAINT invoice_line_qty_positive          CHECK ("qty" > 0);
ALTER TABLE "QuotationLine"       ADD CONSTRAINT quotation_line_qty_positive        CHECK ("qty" > 0);
ALTER TABLE "EstimateLine"        ADD CONSTRAINT estimate_line_qty_positive         CHECK ("qty" > 0);

-- ── CHECK: stock balance running totals never negative (onHand is covered by stock_balance_non_negative) ──
ALTER TABLE "StockBalance" ADD CONSTRAINT stock_balance_totals_non_negative
  CHECK ("receivedTotal" >= 0 AND "issuedTotal" >= 0 AND "returnedTotal" >= 0);

-- ── CHECK: stock movement ledger links ──
-- A REVERSAL always points at the movement it reverses, and only a REVERSAL does.
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_reversal_link
  CHECK (("type" = 'REVERSAL') = ("reversesMovementId" IS NOT NULL));
-- postedAt is set exactly when the movement is POSTED.
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_posted_at
  CHECK (("status" = 'POSTED') = ("postedAt" IS NOT NULL));

-- ── CHECK: invoices ──
ALTER TABLE "Invoice" ADD CONSTRAINT invoice_paid_amount_range
  CHECK ("paidAmount" >= 0 AND "paidAmount" <= "total");
ALTER TABLE "Invoice" ADD CONSTRAINT invoice_issued_has_number_and_date
  CHECK ("status" = 'DRAFT' OR ("number" IS NOT NULL AND "issueDate" IS NOT NULL));
ALTER TABLE "Invoice" ADD CONSTRAINT invoice_issued_has_bill_to
  CHECK ("status" = 'DRAFT' OR "billToNameSnapshot" IS NOT NULL);

-- ── CHECK: percentages 0–100 ──
ALTER TABLE "EstimateVersion"     ADD CONSTRAINT estimate_tax_pct_range
  CHECK ("taxPct" >= 0 AND "taxPct" <= 100);
ALTER TABLE "EstimatePaymentTerm" ADD CONSTRAINT estimate_payment_term_percent_range
  CHECK ("percent" >= 0 AND "percent" <= 100);
ALTER TABLE "ChangeOrder"         ADD CONSTRAINT change_order_supervision_pct_range
  CHECK ("supervisionPct" >= 0 AND "supervisionPct" <= 100);
ALTER TABLE "PaymentMilestone"    ADD CONSTRAINT payment_milestone_percent_range
  CHECK ("percent" IS NULL OR ("percent" >= 0 AND "percent" <= 100));

-- ── CHECK: periods and date ranges ──
ALTER TABLE "PayrollRun"        ADD CONSTRAINT payroll_run_month_range  CHECK ("periodMonth" BETWEEN 1 AND 12);
ALTER TABLE "PayrollRun"        ADD CONSTRAINT payroll_run_period_order CHECK ("periodFrom" <= "periodTo");
ALTER TABLE "LeaveRecord"       ADD CONSTRAINT leave_record_range       CHECK ("from" <= "to");
ALTER TABLE "MaterialPrice"     ADD CONSTRAINT material_price_effective_range
  CHECK ("effectiveTo" IS NULL OR "effectiveTo" >= "effectiveFrom");
ALTER TABLE "LaborRate"         ADD CONSTRAINT labor_rate_effective_range
  CHECK ("effectiveTo" IS NULL OR "effectiveTo" >= "effectiveFrom");
ALTER TABLE "AttendanceSession" ADD CONSTRAINT attendance_session_checkout_after_checkin
  CHECK ("checkOutAt" IS NULL OR "checkOutAt" >= "checkInAt");

-- ── CHECK: login identifiers on "user" (Better Auth) ──
-- phone: normalised Egyptian mobile 010/011/012/015 + 8 digits. username: lowercase Latin, starts with a letter, 3–32 chars.
ALTER TABLE "user" ADD CONSTRAINT user_phone_format
  CHECK ("phone" IS NULL OR "phone" ~ '^01[0125][0-9]{8}$');
ALTER TABLE "user" ADD CONSTRAINT user_username_format
  CHECK ("username" IS NULL OR "username" ~ '^[a-z][a-z0-9_.]{2,31}$');

-- ── CHECK: a SITE store belongs to exactly one project; a CENTRAL store to none ──
ALTER TABLE "Store" ADD CONSTRAINT store_site_has_project
  CHECK (("kind" = 'SITE') = ("projectId" IS NOT NULL));

-- ── CHECK: work schedule times are HH:MM (24 h, Cairo) ──
ALTER TABLE "WorkSchedule" ADD CONSTRAINT work_schedule_time_format
  CHECK ("startTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "endTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

-- ── CHECK: a SENT or ACCEPTED estimate version carries sentAt (the freeze marker used by the triggers) ──
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_sent_has_sent_at
  CHECK ("status" NOT IN ('SENT', 'ACCEPTED') OR "sentAt" IS NOT NULL);

-- ── Partial unique: at most one ACCEPTED version per estimate ──
CREATE UNIQUE INDEX estimate_one_accepted_version
  ON "EstimateVersion" ("estimateId")
  WHERE "status" = 'ACCEPTED';

-- ─────────────────────────── Immutability triggers ───────────────────────────
-- Parent rows are read FOR SHARE so a concurrent freeze (lock/send/issue) cannot slip past the check.

-- ── Payroll ──
-- PayrollRun: a LOCKED or PAID run cannot be updated or deleted. The single allowed change is
-- LOCKED → PAID, which may also set "payoutDate" (the model's only payout column). Every other column
-- (period, policy, inputsHash, computedAt, disputeWindowEndsAt, lockedAt, totalNet, createdById, createdAt)
-- must stay identical. Columns added later are frozen by default (row compared as jsonb).
CREATE OR REPLACE FUNCTION forbid_locked_payroll_run_change() RETURNS trigger AS $$
BEGIN
  IF OLD."status" IN ('LOCKED', 'PAID') THEN
    IF TG_OP = 'UPDATE'
       AND OLD."status" = 'LOCKED' AND NEW."status" = 'PAID'
       AND (to_jsonb(NEW) - 'status' - 'payoutDate') = (to_jsonb(OLD) - 'status' - 'payoutDate') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'immutable: payroll run % is %; it cannot be changed or deleted', OLD."id", OLD."status";
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER payroll_run_lock_guard
  BEFORE UPDATE OR DELETE ON "PayrollRun"
  FOR EACH ROW EXECUTE FUNCTION forbid_locked_payroll_run_change();

-- Payslip: no INSERT/UPDATE/DELETE when the old or the new run is LOCKED/PAID (covers moving a payslip
-- between runs). Exception: an UPDATE that changes only "pdfAssetId" (the payslip PDF is rendered by the
-- worker after the run is locked; the figures stay frozen).
CREATE OR REPLACE FUNCTION forbid_locked_payslip_change() RETURNS trigger AS $$
DECLARE
  old_run_status text;
  new_run_status text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT r."status" INTO old_run_status FROM "PayrollRun" r WHERE r."id" = OLD."runId" FOR SHARE;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    SELECT r."status" INTO new_run_status FROM "PayrollRun" r WHERE r."id" = NEW."runId" FOR SHARE;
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

CREATE TRIGGER payslip_lock_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "Payslip"
  FOR EACH ROW EXECUTE FUNCTION forbid_locked_payslip_change();

-- PayslipLine: replaces the init version, which only looked at COALESCE(NEW, OLD) and so let an UPDATE
-- move a line out of a locked payslip. Now both the OLD and the NEW parent payslip are checked.
-- (Trigger payslip_line_lock_guard from the init migration keeps calling this function.)
CREATE OR REPLACE FUNCTION forbid_locked_payroll_change() RETURNS trigger AS $$
DECLARE run_status text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT r."status" INTO run_status
    FROM "Payslip" p JOIN "PayrollRun" r ON r."id" = p."runId"
    WHERE p."id" = OLD."payslipId"
    FOR SHARE OF r;
    IF run_status IN ('LOCKED', 'PAID') THEN
      RAISE EXCEPTION 'immutable: payroll run is locked; payslip line cannot be changed';
    END IF;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    run_status := NULL;
    SELECT r."status" INTO run_status
    FROM "Payslip" p JOIN "PayrollRun" r ON r."id" = p."runId"
    WHERE p."id" = NEW."payslipId"
    FOR SHARE OF r;
    IF run_status IN ('LOCKED', 'PAID') THEN
      RAISE EXCEPTION 'immutable: payroll run is locked; payslip line cannot be changed';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- PolicyVersion: insert-only. A policy change is a new version.
CREATE OR REPLACE FUNCTION forbid_policy_version_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'immutable: policy version % cannot be changed or deleted; create a new version', OLD."id";
END $$ LANGUAGE plpgsql;

CREATE TRIGGER policy_version_immutable
  BEFORE UPDATE OR DELETE ON "PolicyVersion"
  FOR EACH ROW EXECUTE FUNCTION forbid_policy_version_change();

-- ── Estimates ──
-- A version is frozen once "sentAt" is set (or its status is SENT/ACCEPTED; see estimate_version_sent_has_sent_at).
-- The version row itself stays updatable (status transitions, PDFs, acceptance are service-enforced) but cannot be
-- deleted; its sections, lines, BOM components and payment terms cannot be inserted, updated or deleted.
-- The service must finish writing children before it sets "sentAt".
CREATE OR REPLACE FUNCTION assert_estimate_version_editable(version_id text) RETURNS void AS $$
DECLARE frozen boolean;
BEGIN
  IF version_id IS NULL THEN RETURN; END IF;
  SELECT (v."sentAt" IS NOT NULL OR v."status" IN ('SENT', 'ACCEPTED')) INTO frozen
  FROM "EstimateVersion" v WHERE v."id" = version_id
  FOR SHARE;
  -- NOT FOUND → the version is being deleted in this transaction (cascade from a draft); allow.
  IF frozen THEN
    RAISE EXCEPTION 'immutable: estimate version % has been sent; create a new version', version_id;
  END IF;
END $$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION forbid_sent_estimate_version_delete() RETURNS trigger AS $$
BEGIN
  IF OLD."sentAt" IS NOT NULL OR OLD."status" IN ('SENT', 'ACCEPTED') THEN
    RAISE EXCEPTION 'immutable: estimate version % has been sent; it cannot be deleted', OLD."id";
  END IF;
  RETURN OLD;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER estimate_version_sent_delete_guard
  BEFORE DELETE ON "EstimateVersion"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_estimate_version_delete();

-- EstimateSection, EstimatePaymentTerm: rows carry "versionId" directly; check OLD and NEW version.
CREATE OR REPLACE FUNCTION forbid_sent_estimate_child_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN PERFORM assert_estimate_version_editable(OLD."versionId"); END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN PERFORM assert_estimate_version_editable(NEW."versionId"); END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER estimate_section_sent_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "EstimateSection"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_estimate_child_change();

CREATE TRIGGER estimate_payment_term_sent_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "EstimatePaymentTerm"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_estimate_child_change();

-- EstimateLine: check OLD and NEW version, and require the section to belong to the same version
-- (otherwise a draft line could be attached to a sent version's section).
CREATE OR REPLACE FUNCTION forbid_sent_estimate_line_change() RETURNS trigger AS $$
DECLARE section_version text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN PERFORM assert_estimate_version_editable(OLD."versionId"); END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    PERFORM assert_estimate_version_editable(NEW."versionId");
    SELECT s."versionId" INTO section_version FROM "EstimateSection" s WHERE s."id" = NEW."sectionId";
    IF FOUND AND section_version <> NEW."versionId" THEN
      RAISE EXCEPTION 'estimate line % : section % belongs to another version', NEW."id", NEW."sectionId";
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER estimate_line_sent_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "EstimateLine"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_estimate_line_change();

-- EstimateLineComponent: walk up line → version for OLD and NEW line.
CREATE OR REPLACE FUNCTION forbid_sent_estimate_component_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM assert_estimate_version_editable((SELECT l."versionId" FROM "EstimateLine" l WHERE l."id" = OLD."lineId"));
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    PERFORM assert_estimate_version_editable((SELECT l."versionId" FROM "EstimateLine" l WHERE l."id" = NEW."lineId"));
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER estimate_line_component_sent_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "EstimateLineComponent"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_estimate_component_change();

-- ── Stock ledger ──
-- A POSTED movement cannot be updated or deleted; corrections are REVERSAL movements. PENDING_APPROVAL rows
-- stay updatable (approve → POSTED, reject → REJECTED). Side effect: deleting a supplier/contractor/purchase
-- invoice referenced by a posted movement fails (its ON DELETE SET NULL would update the movement).
CREATE OR REPLACE FUNCTION forbid_posted_stock_movement_change() RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'POSTED' THEN
    RAISE EXCEPTION 'immutable: stock movement % is posted; correct it with a REVERSAL movement', OLD."id";
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER stock_movement_posted_guard
  BEFORE UPDATE OR DELETE ON "StockMovement"
  FOR EACH ROW EXECUTE FUNCTION forbid_posted_stock_movement_change();

-- ── Client finance ──
-- Invoice: only a DRAFT invoice may be deleted. Once issued (status <> DRAFT) only these columns may change:
--   "status"      forward only: never back to DRAFT, and VOID is terminal
--   "paidAmount"  projection of PaymentAllocation
--   "voidReason"  set when voiding
--   "pdfAssetId"  render-cache pointer for the PDF of the frozen document
-- Everything else (number, client, project, milestone, quotation, dates, bill-to snapshot, subtotal, total,
-- createdById, createdAt) is frozen. Corrections are credit notes (phase 7).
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
    IF OLD."status" = 'VOID' AND NEW."status" <> 'VOID' THEN
      RAISE EXCEPTION 'immutable: invoice % is VOID', OLD."id";
    END IF;
    IF (to_jsonb(NEW) - 'status' - 'paidAmount' - 'voidReason' - 'pdfAssetId')
       <> (to_jsonb(OLD) - 'status' - 'paidAmount' - 'voidReason' - 'pdfAssetId') THEN
      RAISE EXCEPTION 'immutable: invoice % is issued; only status, payment and void fields can change', OLD."id";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER invoice_issued_guard
  BEFORE UPDATE OR DELETE ON "Invoice"
  FOR EACH ROW EXECUTE FUNCTION forbid_issued_invoice_change();

-- InvoiceLine: no INSERT/UPDATE/DELETE unless the old and the new parent invoice are DRAFT.
CREATE OR REPLACE FUNCTION forbid_issued_invoice_line_change() RETURNS trigger AS $$
DECLARE invoice_status text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT i."status" INTO invoice_status FROM "Invoice" i WHERE i."id" = OLD."invoiceId" FOR SHARE;
    IF invoice_status <> 'DRAFT' THEN
      RAISE EXCEPTION 'immutable: invoice % is %; its lines cannot change', OLD."invoiceId", invoice_status;
    END IF;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    invoice_status := NULL;
    SELECT i."status" INTO invoice_status FROM "Invoice" i WHERE i."id" = NEW."invoiceId" FOR SHARE;
    IF invoice_status <> 'DRAFT' THEN
      RAISE EXCEPTION 'immutable: invoice % is %; its lines cannot change', NEW."invoiceId", invoice_status;
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER invoice_line_issued_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "InvoiceLine"
  FOR EACH ROW EXECUTE FUNCTION forbid_issued_invoice_line_change();
