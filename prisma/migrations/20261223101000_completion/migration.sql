-- Completion of phase 1 (gap audit of 2026-12-23): supplier bills on receipts, days corrected by hand, voidable salary
-- rows, overtime taken back, cancelled drafts and projects, client files, documents, photos tagged with a section,
-- foreign keys for the portal-lock actors. Every new column is nullable or has a default; nothing is rewritten.

-- DropForeignKey
ALTER TABLE "CustodyTransaction" DROP CONSTRAINT "CustodyTransaction_projectId_fkey";

-- DropIndex
DROP INDEX "PurchaseInvoice_supplierId_idx";

-- DropIndex
DROP INDEX "SalaryHistory_employeeId_effectiveFrom_key";

-- AlterTable
ALTER TABLE "EstimateVersion" ADD COLUMN     "decisionNote" TEXT,
ADD COLUMN     "discountReasonOnPdf" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "LeaveRecord" ADD COLUMN     "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "MediaAsset" ADD COLUMN     "clientId" TEXT,
ADD COLUMN     "estimateSectionId" TEXT,
ADD COLUMN     "fileName" TEXT,
ADD COLUMN     "fromLibrary" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "OvertimeRequest" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMPTZ(6),
ADD COLUMN     "cancelledById" TEXT;

-- AlterTable
ALTER TABLE "PurchaseInvoice" ADD COLUMN     "clientMutationId" TEXT,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "recordedXid" xid8 NOT NULL DEFAULT pg_current_xact_id(),
ADD COLUMN     "voidReason" TEXT,
ADD COLUMN     "voidedAt" TIMESTAMPTZ(6),
ADD COLUMN     "voidedById" TEXT;

-- AlterTable
ALTER TABLE "Quotation" ADD COLUMN     "versionOfId" TEXT;

-- AlterTable
ALTER TABLE "SalaryHistory" ADD COLUMN     "voidReason" TEXT,
ADD COLUMN     "voidedAt" TIMESTAMPTZ(6),
ADD COLUMN     "voidedById" TEXT;

-- AlterTable
ALTER TABLE "TaskTemplate" ADD COLUMN     "checklist" JSONB;

-- CreateTable
CREATE TABLE "PurchaseInvoiceLine" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "movementId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "costBefore" DECIMAL(14,2) NOT NULL,
    "returnedQty" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "returnedCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "adjustment" DECIMAL(14,2) NOT NULL,
    "stockValueDelta" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "voidedAt" TIMESTAMPTZ(6),
    "voidValueDelta" DECIMAL(14,2),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseInvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManualAttendance" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "workDate" DATE NOT NULL,
    "inAt" TIMESTAMPTZ(6) NOT NULL,
    "outAt" TIMESTAMPTZ(6),
    "reason" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMPTZ(6),
    "cancelledById" TEXT,
    "cancelReason" TEXT,

    CONSTRAINT "ManualAttendance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PurchaseInvoiceLine_invoiceId_idx" ON "PurchaseInvoiceLine"("invoiceId");

-- CreateIndex
CREATE INDEX "PurchaseInvoiceLine_movementId_idx" ON "PurchaseInvoiceLine"("movementId");

-- CreateIndex
CREATE INDEX "ManualAttendance_employeeId_workDate_idx" ON "ManualAttendance"("employeeId", "workDate");

-- CreateIndex
CREATE INDEX "ManualAttendance_workDate_idx" ON "ManualAttendance"("workDate");

-- CreateIndex
CREATE INDEX "ContractorPayment_receiptAssetId_idx" ON "ContractorPayment"("receiptAssetId");

-- CreateIndex
CREATE INDEX "LockSuggestion_closedById_idx" ON "LockSuggestion"("closedById");

-- CreateIndex
CREATE INDEX "MediaAsset_clientId_idx" ON "MediaAsset"("clientId");

-- CreateIndex
CREATE INDEX "MediaAsset_estimateSectionId_idx" ON "MediaAsset"("estimateSectionId");

-- CreateIndex
CREATE INDEX "PortalLock_lockedById_idx" ON "PortalLock"("lockedById");

-- CreateIndex
CREATE INDEX "PortalLock_overrideById_idx" ON "PortalLock"("overrideById");

-- CreateIndex
CREATE INDEX "PortalLock_releasedById_idx" ON "PortalLock"("releasedById");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseInvoice_clientMutationId_key" ON "PurchaseInvoice"("clientMutationId");

-- CreateIndex
CREATE INDEX "PurchaseInvoice_supplierId_date_idx" ON "PurchaseInvoice"("supplierId", "date");

-- CreateIndex
CREATE INDEX "PurchaseInvoice_date_idx" ON "PurchaseInvoice"("date");

-- CreateIndex
CREATE INDEX "PurchaseInvoice_assetId_idx" ON "PurchaseInvoice"("assetId");

-- CreateIndex
CREATE INDEX "Quotation_versionOfId_idx" ON "Quotation"("versionOfId");

-- CreateIndex
CREATE INDEX "SalaryHistory_employeeId_effectiveFrom_idx" ON "SalaryHistory"("employeeId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "StockMovement_signatureAssetId_idx" ON "StockMovement"("signatureAssetId");

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_versionOfId_fkey" FOREIGN KEY ("versionOfId") REFERENCES "Quotation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_signatureAssetId_fkey" FOREIGN KEY ("signatureAssetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseInvoice" ADD CONSTRAINT "PurchaseInvoice_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseInvoiceLine" ADD CONSTRAINT "PurchaseInvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "PurchaseInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseInvoiceLine" ADD CONSTRAINT "PurchaseInvoiceLine_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "StockMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractorPayment" ADD CONSTRAINT "ContractorPayment_receiptAssetId_fkey" FOREIGN KEY ("receiptAssetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManualAttendance" ADD CONSTRAINT "ManualAttendance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustodyTransaction" ADD CONSTRAINT "CustodyTransaction_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LockSuggestion" ADD CONSTRAINT "LockSuggestion_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PortalLock" ADD CONSTRAINT "PortalLock_lockedById_fkey" FOREIGN KEY ("lockedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PortalLock" ADD CONSTRAINT "PortalLock_overrideById_fkey" FOREIGN KEY ("overrideById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PortalLock" ADD CONSTRAINT "PortalLock_releasedById_fkey" FOREIGN KEY ("releasedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_estimateSectionId_fkey" FOREIGN KEY ("estimateSectionId") REFERENCES "EstimateSection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ═════════════════════════════ completion (raw SQL) ═════════════════════════════
-- docs/00-requirements.md §5 "Completion (2026-12-23)". Guards raise "immutable: …" (→ 423).

-- ── Salary history: a row typed by mistake is voided (once, with who and why) and ignored from then on ──
CREATE UNIQUE INDEX salary_history_one_live_per_date ON "SalaryHistory" ("employeeId", "effectiveFrom")
  WHERE "voidedAt" IS NULL;
ALTER TABLE "SalaryHistory" ADD CONSTRAINT salary_history_void CHECK (
  ("voidedAt" IS NULL) = ("voidedById" IS NULL) AND ("voidedAt" IS NULL) = ("voidReason" IS NULL)
  AND ("voidReason" IS NULL OR btrim("voidReason") <> ''));
CREATE OR REPLACE FUNCTION guard_salary_history() RETURNS trigger AS $$
DECLARE
  r RECORD;
  eff date := CASE WHEN TG_OP = 'INSERT' THEN NEW."effectiveFrom" ELSE OLD."effectiveFrom" END;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: salary row % is history; void it with a reason', OLD."id";
  END IF;
  IF TG_OP = 'INSERT' AND NEW."voidedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'immutable: salary row % must be inserted live', NEW."id";
  END IF;
  IF TG_OP = 'UPDATE' AND (OLD."voidedAt" IS NOT NULL OR NEW."voidedAt" IS NULL
     OR (to_jsonb(NEW) - 'voidedAt' - 'voidReason' - 'voidedById') <> (to_jsonb(OLD) - 'voidedAt' - 'voidReason' - 'voidedById')) THEN
    RAISE EXCEPTION 'immutable: salary row % is history; the only change is voiding it once', OLD."id";
  END IF;
  -- neither a new row nor a void may change a payslip the owner already approved
  FOR r IN SELECT p."id", p."status"::text AS status
           FROM "PayrollRun" p JOIN "Payslip" s ON s."runId" = p."id" AND s."employeeId" = NEW."employeeId"
           WHERE p."periodTo" >= eff
             -- a later row that already governs the whole period keeps that payslip as it is
             AND NOT EXISTS (SELECT 1 FROM "SalaryHistory" h WHERE h."employeeId" = NEW."employeeId" AND h."id" <> NEW."id"
                             AND h."voidedAt" IS NULL AND h."effectiveFrom" > eff AND h."effectiveFrom" <= p."periodFrom")
           FOR SHARE OF p LOOP
    IF payroll_run_frozen(r.status) THEN
      RAISE EXCEPTION 'immutable: a salary effective % changes payroll run % (%), approved or locked', eff, r."id", r.status;
    END IF;
  END LOOP;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ── Overtime: an approved request can be taken back until payroll freezes its day (overtime_request_payroll_lock) ──
ALTER TABLE "OvertimeRequest" ADD CONSTRAINT overtime_request_taken_back CHECK (
  ("cancelledAt" IS NULL) = ("cancelledById" IS NULL) AND ("cancelledAt" IS NULL) = ("cancelReason" IS NULL)
  AND ("cancelledAt" IS NULL OR ("status" = 'CANCELLED' AND btrim("cancelReason") <> '')));
CREATE OR REPLACE FUNCTION guard_overtime_request() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: overtime request % cannot be deleted', OLD."id";
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'PENDING' THEN
      RAISE EXCEPTION 'immutable: overtime request % must be created PENDING', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."status" <> 'PENDING' AND NOT (OLD."status" = 'APPROVED' AND NEW."status" = 'CANCELLED') THEN
    RAISE EXCEPTION 'immutable: overtime request % was decided (%)', OLD."id", OLD."status";
  END IF;
  IF OLD."status" = 'APPROVED' THEN
    -- the approval stays as it was; who took it back, when and why is written next to it
    IF NEW."cancelledAt" IS NULL
       OR (to_jsonb(NEW) - 'status' - 'cancelledAt' - 'cancelledById' - 'cancelReason')
          <> (to_jsonb(OLD) - 'status' - 'cancelledAt' - 'cancelledById' - 'cancelReason') THEN
      RAISE EXCEPTION 'immutable: overtime request % : taking an approval back only records who, when and why', OLD."id";
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'decidedById' - 'decidedAt' - 'decisionNote')
     <> (to_jsonb(OLD) - 'status' - 'decidedById' - 'decidedAt' - 'decisionNote') THEN
    RAISE EXCEPTION 'immutable: overtime request % : only the decision can change', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ── A day the office corrected by hand ──
ALTER TABLE "ManualAttendance" ADD CONSTRAINT manual_attendance_times CHECK (
  ("inAt" AT TIME ZONE 'Africa/Cairo')::date = "workDate"
  AND ("outAt" IS NULL OR ("outAt" > "inAt" AND "outAt" <= "inAt" + interval '24 hours')));
ALTER TABLE "ManualAttendance" ADD CONSTRAINT manual_attendance_reason CHECK (btrim("reason") <> '');
ALTER TABLE "ManualAttendance" ADD CONSTRAINT manual_attendance_cancel CHECK (
  ("cancelledAt" IS NULL) = ("cancelledById" IS NULL) AND ("cancelledAt" IS NULL) = ("cancelReason" IS NULL)
  AND ("cancelReason" IS NULL OR btrim("cancelReason") <> ''));
CREATE UNIQUE INDEX manual_attendance_one_live_per_day ON "ManualAttendance" ("employeeId", "workDate")
  WHERE "cancelledAt" IS NULL;
CREATE OR REPLACE FUNCTION guard_manual_attendance() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: manual attendance % cannot be deleted; cancel it with a reason', OLD."id";
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'immutable: manual attendance % must be inserted live', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."cancelledAt" IS NOT NULL OR NEW."cancelledAt" IS NULL
     OR (to_jsonb(NEW) - 'cancelledAt' - 'cancelledById' - 'cancelReason')
        <> (to_jsonb(OLD) - 'cancelledAt' - 'cancelledById' - 'cancelReason') THEN
    RAISE EXCEPTION 'immutable: manual attendance % : the only change is cancelling it once', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER manual_attendance_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "ManualAttendance"
  FOR EACH ROW EXECUTE FUNCTION guard_manual_attendance();
CREATE TRIGGER manual_attendance_payroll_lock
  BEFORE INSERT OR UPDATE OR DELETE ON "ManualAttendance"
  FOR EACH ROW EXECUTE FUNCTION guard_attendance_payroll_lock();
-- An approved month freezes what its payslips were computed from. A flag about a phone, a network, a photo or the
-- quality of a location never enters one: it is still decided (and a new phone approved) after the approval.
DROP TRIGGER attendance_exception_payroll_lock ON "AttendanceException";
CREATE TRIGGER attendance_exception_payroll_lock
  BEFORE INSERT OR DELETE ON "AttendanceException"
  FOR EACH ROW EXECUTE FUNCTION guard_attendance_payroll_lock();
CREATE TRIGGER attendance_exception_payroll_lock_update
  BEFORE UPDATE ON "AttendanceException"
  FOR EACH ROW
  WHEN (NOT (OLD."kind" IN ('NEW_DEVICE', 'FOREIGN_IP', 'DUPLICATE_PHOTO', 'PUSH_DISABLED', 'OUTSIDE_FENCE_ATTEMPT',
                            'POOR_ACCURACY', 'JITTER_SUSPECT', 'SPEED_SUSPECT')
             AND NEW."kind" = OLD."kind" AND NEW."workDate" = OLD."workDate" AND NEW."employeeId" = OLD."employeeId"))
  EXECUTE FUNCTION guard_attendance_payroll_lock();
-- A raw punch never changes, but whose it is can be put right (a mistyped device number) until payroll approves the day.
CREATE OR REPLACE FUNCTION guard_fingerprint_row() RETURNS trigger AS $$
DECLARE
  d date;
  r RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: fingerprint row % is a raw import row', OLD."id";
  END IF;
  IF (to_jsonb(NEW) - 'employeeId') <> (to_jsonb(OLD) - 'employeeId') THEN
    RAISE EXCEPTION 'immutable: fingerprint row % : only the employee mapping can be set', OLD."id";
  END IF;
  IF OLD."employeeId" IS NOT NULL AND NEW."employeeId" IS DISTINCT FROM OLD."employeeId" THEN
    d := (OLD."punchedAt" AT TIME ZONE 'Africa/Cairo')::date;
    FOR r IN SELECT p."id", p."status"::text AS status FROM "PayrollRun" p
             WHERE d BETWEEN p."periodFrom" AND p."periodTo" FOR SHARE LOOP
      IF payroll_run_frozen(r.status) THEN
        RAISE EXCEPTION 'immutable: fingerprint row % on % belongs to payroll run % (%), approved or locked', OLD."id", d, r."id", r.status;
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ── Quotations: a draft made by mistake is cancelled (its number stays taken); a new version knows what it replaces ──
ALTER TABLE "Quotation" DROP CONSTRAINT quotation_sent_columns;
ALTER TABLE "Quotation" ADD CONSTRAINT quotation_sent_columns
  CHECK (("status" IN ('DRAFT', 'CANCELLED')) = ("sentAt" IS NULL)
     AND ("sentAt" IS NULL OR ("contentHash" IS NOT NULL AND "billToNameSnapshot" IS NOT NULL)));
ALTER TABLE "Quotation" ADD CONSTRAINT quotation_not_own_version
  CHECK ("versionOfId" IS NULL OR "versionOfId" <> "id");
CREATE OR REPLACE FUNCTION forbid_sent_quotation_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'immutable: quotation % cannot be created as %; insert it as DRAFT', NEW."id", NEW."status";
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: quotation % cannot be deleted (numbers stay gapless); cancel the draft', OLD."id";
  END IF;
  IF NEW."status" <> OLD."status" AND NOT (
       (OLD."status" = 'DRAFT' AND NEW."status" IN ('SENT', 'CANCELLED'))
    OR (OLD."status" = 'SENT' AND NEW."status" IN ('ACCEPTED', 'REJECTED', 'EXPIRED'))
    OR (OLD."status" = 'ACCEPTED' AND NEW."status" = 'INVOICED')) THEN
    RAISE EXCEPTION 'immutable: quotation % is %; it cannot move to %', OLD."id", OLD."status", NEW."status";
  END IF;
  IF OLD."status" = 'DRAFT' THEN RETURN NEW; END IF;
  IF (OLD."acceptedAt" IS NOT NULL AND NEW."acceptedAt" IS DISTINCT FROM OLD."acceptedAt")
     OR (OLD."rejectedAt" IS NOT NULL AND NEW."rejectedAt" IS DISTINCT FROM OLD."rejectedAt")
     OR (OLD."decidedById" IS NOT NULL AND NEW."decidedById" IS DISTINCT FROM OLD."decidedById")
     OR (OLD."rejectReason" IS NOT NULL AND NEW."rejectReason" IS DISTINCT FROM OLD."rejectReason")
     OR (OLD."replacedById" IS NOT NULL AND NEW."replacedById" IS DISTINCT FROM OLD."replacedById") THEN
    RAISE EXCEPTION 'immutable: quotation % : the decision is already recorded', OLD."id";
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'acceptedAt' - 'rejectedAt' - 'rejectReason' - 'decidedById' - 'pdfAssetId' - 'replacedById' - 'updatedAt')
     <> (to_jsonb(OLD) - 'status' - 'acceptedAt' - 'rejectedAt' - 'rejectReason' - 'decidedById' - 'pdfAssetId' - 'replacedById' - 'updatedAt') THEN
    RAISE EXCEPTION 'immutable: quotation % has been sent; only its status and decision can change', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ── Projects: one created by mistake is cancelled before it starts; its estimate may then start another one ──
ALTER TABLE "Project" DROP CONSTRAINT project_geofence_required;
ALTER TABLE "Project" ADD CONSTRAINT project_geofence_required
  CHECK ("status" IN ('PLANNED', 'CANCELLED') OR "lat" IS NOT NULL);
DROP INDEX project_accepted_version_unique;
CREATE UNIQUE INDEX project_accepted_version_unique ON "Project" ("acceptedVersionId")
  WHERE "acceptedVersionId" IS NOT NULL AND "status" <> 'CANCELLED';
CREATE OR REPLACE FUNCTION guard_project_cancel() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" = 'CANCELLED' THEN
      RAISE EXCEPTION 'immutable: project % cannot be created cancelled', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."status" = OLD."status" THEN RETURN NEW; END IF;
  IF OLD."status" = 'CANCELLED' THEN
    RAISE EXCEPTION 'immutable: project % is cancelled', OLD."id";
  END IF;
  IF NEW."status" = 'CANCELLED' AND OLD."status" <> 'PLANNED' THEN
    RAISE EXCEPTION 'immutable: project % is %; only a planned project can be cancelled', OLD."id", OLD."status";
  END IF;
  -- its estimate is free for another project from here on, so nothing of value may stay on this one
  IF NEW."status" = 'CANCELLED' AND (
       EXISTS (SELECT 1 FROM "Invoice" i WHERE i."projectId" = OLD."id" AND i."status" <> 'VOID')
    OR EXISTS (SELECT 1 FROM "StockBalance" b JOIN "Store" s ON s."id" = b."storeId"
               WHERE s."projectId" = OLD."id" AND b."onHand" <> 0)
    OR EXISTS (SELECT 1 FROM "StockMovement" m JOIN "Store" s ON s."id" = m."storeId"
               WHERE s."projectId" = OLD."id" AND m."status" = 'PENDING_APPROVAL')
    -- goods a supplier delivered here, even if they were moved on since: their bill belongs to this project
    OR EXISTS (SELECT 1 FROM "StockMovement" m JOIN "Store" s ON s."id" = m."storeId"
               WHERE s."projectId" = OLD."id" AND m."type" = 'RECEIPT' AND m."status" = 'POSTED' AND NOT m."clientSupplied"
                 AND NOT EXISTS (SELECT 1 FROM "StockMovement" r
                                 WHERE r."reversesMovementId" = m."id" AND r."status" = 'POSTED'))
    OR (SELECT COALESCE(sum(c."amount"), 0) FROM "ProjectCostEntry" c WHERE c."projectId" = OLD."id") <> 0) THEN
    RAISE EXCEPTION 'immutable: project % has invoices, stock or cost; it cannot be cancelled', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER project_cancel_guard
  BEFORE INSERT OR UPDATE OF "status" ON "Project"
  FOR EACH ROW EXECUTE FUNCTION guard_project_cancel();
-- the other direction: its estimate's instalments are billed on the project that replaced it. The share lock makes a
-- cancellation wait for the invoice (and then see it), and the invoice wait for a cancellation.
CREATE OR REPLACE FUNCTION forbid_invoice_on_cancelled_project() RETURNS trigger AS $$
DECLARE
  st text;
BEGIN
  IF NEW."projectId" IS NULL THEN RETURN NEW; END IF;
  SELECT p."status"::text INTO st FROM "Project" p WHERE p."id" = NEW."projectId" FOR SHARE;
  IF st = 'CANCELLED' THEN
    RAISE EXCEPTION 'immutable: project % is cancelled; nothing is invoiced on it', NEW."projectId";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER invoice_cancelled_project_guard
  BEFORE INSERT OR UPDATE OF "projectId" ON "Invoice"
  FOR EACH ROW EXECUTE FUNCTION forbid_invoice_on_cancelled_project();

-- ── Supplier bills: voided, never edited or deleted (the scan can be added once, later) ──
ALTER TABLE "PurchaseInvoice" ADD CONSTRAINT purchase_invoice_total CHECK ("total" > 0);
ALTER TABLE "PurchaseInvoice" ADD CONSTRAINT purchase_invoice_number CHECK ("number" IS NULL OR btrim("number") <> '');
ALTER TABLE "PurchaseInvoice" ADD CONSTRAINT purchase_invoice_void CHECK (
  ("voidedAt" IS NULL) = ("voidedById" IS NULL) AND ("voidedAt" IS NULL) = ("voidReason" IS NULL)
  AND ("voidReason" IS NULL OR btrim("voidReason") <> ''));
CREATE UNIQUE INDEX purchase_invoice_one_live_number ON "PurchaseInvoice" ("supplierId", lower(btrim("number")))
  WHERE "number" IS NOT NULL AND "voidedAt" IS NULL;
CREATE OR REPLACE FUNCTION guard_purchase_invoice() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: supplier bill % cannot be deleted; void it with a reason', OLD."id";
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."voidedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'immutable: supplier bill % must be inserted live', NEW."id";
    END IF;
    NEW."recordedXid" := pg_current_xact_id();
    RETURN NEW;
  END IF;
  IF OLD."voidedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'immutable: supplier bill % is void', OLD."id";
  END IF;
  IF (OLD."assetId" IS NOT NULL AND NEW."assetId" IS DISTINCT FROM OLD."assetId")
     OR (to_jsonb(NEW) - 'voidedAt' - 'voidReason' - 'voidedById' - 'assetId')
        <> (to_jsonb(OLD) - 'voidedAt' - 'voidReason' - 'voidedById' - 'assetId') THEN
    RAISE EXCEPTION 'immutable: supplier bill % : void it and record it again', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER purchase_invoice_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "PurchaseInvoice"
  FOR EACH ROW EXECUTE FUNCTION guard_purchase_invoice();

ALTER TABLE "PurchaseInvoiceLine" ADD CONSTRAINT purchase_invoice_line_money
  CHECK ("amount" >= 0 AND "costBefore" >= 0 AND "returnedQty" >= 0 AND "returnedCost" >= 0
         AND ("returnedQty" > 0 OR "returnedCost" = 0)
         AND "adjustment" = "amount" - "costBefore" + "returnedCost");
ALTER TABLE "PurchaseInvoiceLine" ADD CONSTRAINT purchase_invoice_line_void
  CHECK (("voidedAt" IS NULL) = ("voidValueDelta" IS NULL));
CREATE UNIQUE INDEX purchase_invoice_line_one_live_per_receipt ON "PurchaseInvoiceLine" ("movementId")
  WHERE "voidedAt" IS NULL;
CREATE OR REPLACE FUNCTION guard_purchase_invoice_line() RETURNS trigger AS $$
DECLARE
  inv RECORD;
  mv  RECORD;
  used numeric;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: supplier bill line % cannot be deleted; void the bill', OLD."id";
  END IF;
  SELECT i."supplierId", i."total", i."voidedAt", i."recordedXid" INTO inv
  FROM "PurchaseInvoice" i WHERE i."id" = NEW."invoiceId" FOR NO KEY UPDATE;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."voidedAt" IS NOT NULL OR NEW."voidedAt" IS NULL OR inv."voidedAt" IS NULL
       OR (to_jsonb(NEW) - 'voidedAt' - 'voidValueDelta') <> (to_jsonb(OLD) - 'voidedAt' - 'voidValueDelta') THEN
      RAISE EXCEPTION 'immutable: supplier bill line % : it changes only when its bill is voided', OLD."id";
    END IF;
    RETURN NEW;
  END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'immutable: supplier bill lines must be written in a READ COMMITTED transaction (this one is %)',
      current_setting('transaction_isolation');
  END IF;
  IF inv."voidedAt" IS NOT NULL OR NEW."voidedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'immutable: supplier bill % is void', NEW."invoiceId";
  END IF;
  -- a bill is written once, with its lines, in one transaction (adding its scan later does not open it again)
  IF inv."recordedXid" <> pg_current_xact_id() THEN
    RAISE EXCEPTION 'immutable: supplier bill % is already recorded; void it and record it again', NEW."invoiceId";
  END IF;
  -- the same lock a reversal takes: a receipt is either billed or reversed
  SELECT m."type"::text AS type, m."status"::text AS status, m."supplierId", m."clientSupplied",
         COALESCE(m."totalCost", 0) AS cost INTO mv
  FROM "StockMovement" m WHERE m."id" = NEW."movementId" FOR NO KEY UPDATE;
  IF NOT FOUND OR mv.type <> 'RECEIPT' OR mv.status <> 'POSTED' OR mv."clientSupplied" THEN
    RAISE EXCEPTION 'immutable: supplier bill line % needs a posted receipt the company bought', NEW."id";
  END IF;
  IF mv."supplierId" IS DISTINCT FROM inv."supplierId" THEN
    RAISE EXCEPTION 'immutable: supplier bill line % : receipt % came from another supplier', NEW."id", NEW."movementId";
  END IF;
  IF EXISTS (SELECT 1 FROM "StockMovement" r WHERE r."reversesMovementId" = NEW."movementId") THEN
    RAISE EXCEPTION 'immutable: supplier bill line % : receipt % was reversed', NEW."id", NEW."movementId";
  END IF;
  IF NEW."costBefore" <> mv.cost THEN
    RAISE EXCEPTION 'immutable: supplier bill line % : receipt % was posted at %, not %', NEW."id", NEW."movementId", mv.cost, NEW."costBefore";
  END IF;
  SELECT COALESCE(sum(l."amount"), 0) INTO used FROM "PurchaseInvoiceLine" l WHERE l."invoiceId" = NEW."invoiceId";
  IF used + NEW."amount" > inv."total" THEN
    RAISE EXCEPTION 'immutable: supplier bill % : its lines (% + %) exceed its total %', NEW."invoiceId", used, NEW."amount", inv."total";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER purchase_invoice_line_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "PurchaseInvoiceLine"
  FOR EACH ROW EXECUTE FUNCTION guard_purchase_invoice_line();

-- a void bill keeps no live line (checked at commit: the bill is voided first, then its lines)
CREATE OR REPLACE FUNCTION check_purchase_invoice_void() RETURNS trigger AS $$
BEGIN
  IF NEW."voidedAt" IS NOT NULL
     AND EXISTS (SELECT 1 FROM "PurchaseInvoiceLine" l WHERE l."invoiceId" = NEW."id" AND l."voidedAt" IS NULL) THEN
    RAISE EXCEPTION 'immutable: supplier bill % was voided without its lines', NEW."id";
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER purchase_invoice_void_complete
  AFTER UPDATE ON "PurchaseInvoice" DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_purchase_invoice_void();

-- a billed receipt is not reversed until its bill is voided (the bill already moved the project's cost)
CREATE OR REPLACE FUNCTION forbid_billed_receipt_reversal() RETURNS trigger AS $$
BEGIN
  IF NEW."reversesMovementId" IS NULL THEN RETURN NEW; END IF;
  -- an older snapshot would not see a bill that was committed meanwhile
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'immutable: a REVERSAL must be written in a READ COMMITTED transaction (this one is %)',
      current_setting('transaction_isolation');
  END IF;
  PERFORM 1 FROM "StockMovement" m WHERE m."id" = NEW."reversesMovementId" FOR NO KEY UPDATE;
  IF EXISTS (SELECT 1 FROM "PurchaseInvoiceLine" l WHERE l."movementId" = NEW."reversesMovementId" AND l."voidedAt" IS NULL) THEN
    RAISE EXCEPTION 'immutable: receipt % is on a supplier bill; void the bill before reversing it', NEW."reversesMovementId";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER stock_movement_reversal_bill_guard
  BEFORE INSERT ON "StockMovement"
  FOR EACH ROW EXECUTE FUNCTION forbid_billed_receipt_reversal();

-- ── Media: documents, client files, photos tagged with a section ──
ALTER TABLE "MediaAsset" ADD CONSTRAINT media_client_file
  CHECK ("clientId" IS NULL OR ("projectId" IS NULL AND "visibility" IN ('INTERNAL', 'HIDDEN')));
ALTER TABLE "MediaAsset" ADD CONSTRAINT media_section_needs_project
  CHECK ("estimateSectionId" IS NULL OR "projectId" IS NOT NULL);
CREATE OR REPLACE FUNCTION guard_media_asset() RETURNS trigger AS $$
DECLARE
  pid text;
  rs text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: media % cannot be deleted (hide it)', OLD."id";
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."id" <> OLD."id" OR NEW."kind" <> OLD."kind" OR NEW."storageKey" <> OLD."storageKey"
       OR NEW."uploadedById" <> OLD."uploadedById"
       OR NEW."mime" <> OLD."mime" OR NEW."sizeBytes" <> OLD."sizeBytes" OR NEW."createdAt" <> OLD."createdAt"
       OR NEW."pHash" IS DISTINCT FROM OLD."pHash" OR NEW."sha256" IS DISTINCT FROM OLD."sha256"
       OR NEW."takenAt" IS DISTINCT FROM OLD."takenAt" OR NEW."lat" IS DISTINCT FROM OLD."lat"
       OR NEW."lng" IS DISTINCT FROM OLD."lng"
       OR (OLD."thumbKey" IS NOT NULL AND NEW."thumbKey" IS DISTINCT FROM OLD."thumbKey")
       OR (OLD."watermarkKey" IS NOT NULL AND NEW."watermarkKey" IS DISTINCT FROM OLD."watermarkKey")
       OR NEW."fileName" IS DISTINCT FROM OLD."fileName" OR NEW."fromLibrary" <> OLD."fromLibrary"
       OR (OLD."projectId" IS NOT NULL AND NEW."projectId" IS DISTINCT FROM OLD."projectId")
       OR (OLD."clientMutationId" IS NOT NULL AND NEW."clientMutationId" IS DISTINCT FROM OLD."clientMutationId")
       OR (OLD."purgedAt" IS NOT NULL AND NEW."purgedAt" IS DISTINCT FROM OLD."purgedAt") THEN
      RAISE EXCEPTION 'immutable: media % : file, capture data and owner are fixed', OLD."id";
    END IF;
    IF (OLD."taskId" IS NOT NULL AND NEW."taskId" IS DISTINCT FROM OLD."taskId")
       OR (OLD."dailyReportId" IS NOT NULL AND NEW."dailyReportId" IS DISTINCT FROM OLD."dailyReportId")
       OR (OLD."stockMovementId" IS NOT NULL AND NEW."stockMovementId" IS DISTINCT FROM OLD."stockMovementId")
       OR (OLD."attendanceSessionId" IS NOT NULL AND NEW."attendanceSessionId" IS DISTINCT FROM OLD."attendanceSessionId")
       OR (OLD."pingId" IS NOT NULL AND NEW."pingId" IS DISTINCT FROM OLD."pingId")
       OR (OLD."morningStatusId" IS NOT NULL AND NEW."morningStatusId" IS DISTINCT FROM OLD."morningStatusId")
       OR (OLD."messageId" IS NOT NULL AND NEW."messageId" IS DISTINCT FROM OLD."messageId")
       OR (OLD."siteVisitId" IS NOT NULL AND NEW."siteVisitId" IS DISTINCT FROM OLD."siteVisitId")
       OR (OLD."clientId" IS NOT NULL AND NEW."clientId" IS DISTINCT FROM OLD."clientId") THEN
      RAISE EXCEPTION 'immutable: media % is already linked', OLD."id";
    END IF;
    IF OLD."publicationId" IS NOT NULL AND NEW."publicationId" IS DISTINCT FROM OLD."publicationId"
       AND NOT (NEW."publicationId" IS NOT NULL AND OLD."visibility" <> 'CLIENT_APPROVED' AND NEW."visibility" = 'CLIENT_APPROVED') THEN
      RAISE EXCEPTION 'immutable: media % : the publication changes only by publishing again', OLD."id";
    END IF;
  END IF;
  IF NEW."taskId" IS NOT NULL AND (TG_OP = 'INSERT' OR OLD."taskId" IS NULL) THEN
    SELECT t."projectId", r."status"::text INTO pid, rs
      FROM "Task" t LEFT JOIN "DailyReport" r ON r."id" = t."dailyReportId" WHERE t."id" = NEW."taskId";
    IF pid IS DISTINCT FROM NEW."projectId" THEN
      RAISE EXCEPTION 'immutable: media % and task % are on different sites', NEW."id", NEW."taskId";
    END IF;
    IF rs IN ('ACCEPTED', 'REJECTED') THEN
      RAISE EXCEPTION 'immutable: media % cannot join a task of a reviewed report', NEW."id";
    END IF;
  END IF;
  IF NEW."dailyReportId" IS NOT NULL AND (TG_OP = 'INSERT' OR OLD."dailyReportId" IS NULL) THEN
    SELECT r."projectId", r."status"::text INTO pid, rs FROM "DailyReport" r WHERE r."id" = NEW."dailyReportId";
    IF pid IS DISTINCT FROM NEW."projectId" THEN
      RAISE EXCEPTION 'immutable: media % and report % are on different sites', NEW."id", NEW."dailyReportId";
    END IF;
    IF rs IN ('ACCEPTED', 'REJECTED') THEN
      RAISE EXCEPTION 'immutable: media % cannot join a reviewed report', NEW."id";
    END IF;
  END IF;
  IF NEW."attendanceSessionId" IS NOT NULL AND (TG_OP = 'INSERT' OR OLD."attendanceSessionId" IS NULL) THEN
    SELECT a."projectId" INTO pid FROM "AttendanceSession" a WHERE a."id" = NEW."attendanceSessionId";
    IF pid IS DISTINCT FROM NEW."projectId" THEN
      RAISE EXCEPTION 'immutable: media % and session % are on different sites', NEW."id", NEW."attendanceSessionId";
    END IF;
  END IF;
  -- the section (بند) a photo shows can be corrected, inside the project's accepted estimate only
  IF NEW."estimateSectionId" IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW."estimateSectionId" IS DISTINCT FROM OLD."estimateSectionId")
     AND NOT EXISTS (SELECT 1 FROM "EstimateSection" s JOIN "Project" p ON p."acceptedVersionId" = s."versionId"
                     WHERE s."id" = NEW."estimateSectionId" AND p."id" = NEW."projectId") THEN
    RAISE EXCEPTION 'immutable: media % : section % is not in the accepted estimate of its site', NEW."id", NEW."estimateSectionId";
  END IF;
  IF NEW."stockMovementId" IS NOT NULL AND (TG_OP = 'INSERT' OR OLD."stockMovementId" IS NULL) THEN
    SELECT s."projectId" INTO pid FROM "StockMovement" m JOIN "Store" s ON s."id" = m."storeId" WHERE m."id" = NEW."stockMovementId";
    IF pid IS DISTINCT FROM NEW."projectId" THEN
      RAISE EXCEPTION 'immutable: media % and stock movement % are on different sites', NEW."id", NEW."stockMovementId";
    END IF;
  END IF;
  IF NEW."publicationId" IS NOT NULL THEN
    SELECT p."projectId" INTO pid FROM "MediaPublication" p WHERE p."id" = NEW."publicationId";
    IF pid IS DISTINCT FROM NEW."projectId" THEN
      RAISE EXCEPTION 'immutable: media % published on another site', NEW."id";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ── Checklists are lists ──
ALTER TABLE "Task" ADD CONSTRAINT task_checklist_list
  CHECK ("checklist" IS NULL OR jsonb_typeof("checklist") = 'array');
ALTER TABLE "TaskTemplate" ADD CONSTRAINT task_template_checklist_list
  CHECK ("checklist" IS NULL OR jsonb_typeof("checklist") = 'array');

-- ── Estimate versions: the note recorded with an acceptance, and whether the client's PDF prints the discount reason ──
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_note_with_decision
  CHECK ("decisionNote" IS NULL OR "decisionChannel" IS NOT NULL);
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_printed_reason_exists
  CHECK (NOT "discountReasonOnPdf" OR "discountReason" IS NOT NULL);
-- supersedes the phase 3 definition: decisionNote is one more decision column (set once, with the decision)
CREATE OR REPLACE FUNCTION forbid_sent_estimate_version_change() RETURNS trigger AS $$
DECLARE
  decision_cols text[] := ARRAY['acceptedAt', 'acceptedById', 'rejectedReason', 'rejectedAt', 'decisionChannel',
                                'decidedById', 'decisionEvidenceAssetId', 'decisionNote'];
  c text;
BEGIN
  IF OLD."sentAt" IS NULL THEN
    IF NEW."status" = OLD."status" AND OLD."status" = 'DRAFT' THEN
      IF NEW."sentAt" IS NOT NULL THEN
        RAISE EXCEPTION 'immutable: estimate version % : sentAt goes with SENT', OLD."id";
      END IF;
      RETURN NEW;
    END IF;
    IF NEW."status" <> OLD."status" AND NOT (
         (OLD."status" = 'DRAFT' AND NEW."status" = 'IN_REVIEW')
      OR (OLD."status" = 'IN_REVIEW' AND NEW."status" IN ('APPROVED_INTERNAL', 'DRAFT'))
      OR (OLD."status" = 'APPROVED_INTERNAL' AND NEW."status" IN ('SENT', 'DRAFT'))) THEN
      RAISE EXCEPTION 'immutable: estimate version % is %; it cannot move to %', OLD."id", OLD."status", NEW."status";
    END IF;
    IF NEW."status" = 'SENT' AND NEW."sentAt" IS NULL THEN
      RAISE EXCEPTION 'immutable: estimate version % : SENT needs sentAt and contentHash in the same update', OLD."id";
    END IF;
    IF NEW."status" <> 'SENT' AND NEW."sentAt" IS NOT NULL THEN
      RAISE EXCEPTION 'immutable: estimate version % : sentAt goes with SENT', OLD."id";
    END IF;
    IF NEW."status" = 'DRAFT' THEN RETURN NEW; END IF;
    IF NEW."status" = 'SENT' THEN
      IF (to_jsonb(NEW) - 'status' - 'submittedAt' - 'pdfAssetIds' - 'editRevision' - 'sentAt' - 'contentHash' - 'validUntil'
            - 'titleSnapshot' - 'areaM2Snapshot' - 'regionNameSnapshot' - 'billToNameSnapshot' - 'billToPhoneSnapshot' - 'billToAddressSnapshot')
         <> (to_jsonb(OLD) - 'status' - 'submittedAt' - 'pdfAssetIds' - 'editRevision' - 'sentAt' - 'contentHash' - 'validUntil'
            - 'titleSnapshot' - 'areaM2Snapshot' - 'regionNameSnapshot' - 'billToNameSnapshot' - 'billToPhoneSnapshot' - 'billToAddressSnapshot') THEN
        RAISE EXCEPTION 'immutable: estimate version % is %; return it for changes before editing', OLD."id", OLD."status";
      END IF;
      RETURN NEW;
    END IF;
    IF (to_jsonb(NEW) - 'status' - 'submittedAt' - 'pdfAssetIds' - 'editRevision')
       <> (to_jsonb(OLD) - 'status' - 'submittedAt' - 'pdfAssetIds' - 'editRevision') THEN
      RAISE EXCEPTION 'immutable: estimate version % is %; return it for changes before editing', OLD."id", OLD."status";
    END IF;
    RETURN NEW;
  END IF;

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
  FOREACH c IN ARRAY decision_cols LOOP
    IF (to_jsonb(OLD) -> c) <> 'null'::jsonb AND (to_jsonb(NEW) -> c) IS DISTINCT FROM (to_jsonb(OLD) -> c) THEN
      RAISE EXCEPTION 'immutable: estimate version % : the client decision is already recorded', OLD."id";
    END IF;
    IF (to_jsonb(NEW) -> c) IS DISTINCT FROM (to_jsonb(OLD) -> c) AND NEW."status" NOT IN ('ACCEPTED', 'REJECTED') THEN
      RAISE EXCEPTION 'immutable: estimate version % : decision details go with ACCEPTED or REJECTED', OLD."id";
    END IF;
  END LOOP;
  IF (to_jsonb(NEW) - 'status' - 'pdfAssetIds' - 'acceptedAt' - 'acceptedById' - 'rejectedReason' - 'rejectedAt'
        - 'decisionChannel' - 'decidedById' - 'decisionEvidenceAssetId' - 'decisionNote')
     <> (to_jsonb(OLD) - 'status' - 'pdfAssetIds' - 'acceptedAt' - 'acceptedById' - 'rejectedReason' - 'rejectedAt'
        - 'decisionChannel' - 'decidedById' - 'decisionEvidenceAssetId' - 'decisionNote') THEN
    RAISE EXCEPTION 'immutable: estimate version % has been sent; only status, the client decision and PDF fields can change', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- A run that was never approved can be deleted with its review comments (the audit row keeps their text); the comments of
-- an approved run stay.
CREATE OR REPLACE FUNCTION guard_payroll_comment() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM "PayrollRun" WHERE "id" = OLD."runId" AND payroll_run_frozen("status"::text)) THEN
      RAISE EXCEPTION 'immutable: payroll comment % cannot be deleted', OLD."id";
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."resolvedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'immutable: payroll comment % must be created open', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."resolvedAt" IS NOT NULL
     OR (to_jsonb(NEW) - 'resolvedAt' - 'resolvedById') <> (to_jsonb(OLD) - 'resolvedAt' - 'resolvedById') THEN
    RAISE EXCEPTION 'immutable: payroll comment % : only its resolution can be set, once', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ── Client payments: a receipt that was missing can be added, once; everything else still only voids ──
CREATE OR REPLACE FUNCTION forbid_client_payment_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: client payment % cannot be deleted; void it with a reason', OLD."id";
  END IF;
  IF to_jsonb(NEW) = to_jsonb(OLD) THEN RETURN NEW; END IF;
  IF OLD."voidedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'immutable: client payment % is void; it cannot be changed', OLD."id";
  END IF;
  IF OLD."receiptAssetId" IS NULL AND NEW."receiptAssetId" IS NOT NULL
     AND (to_jsonb(NEW) - 'receiptAssetId') = (to_jsonb(OLD) - 'receiptAssetId') THEN
    RETURN NEW;
  END IF;
  IF NEW."voidedAt" IS NULL
     OR (to_jsonb(NEW) - 'voidedAt' - 'voidReason' - 'voidedById') <> (to_jsonb(OLD) - 'voidedAt' - 'voidReason' - 'voidedById') THEN
    RAISE EXCEPTION 'immutable: client payment % : the only allowed changes are its missing receipt and voiding it (voidedAt + voidReason + voidedById)', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ── Data: a version sent before this release printed its discount reason; printing it again must give the same paper ──
-- (its stored hash was computed without the flag; nothing computes it again). The freeze trigger is switched off for
-- this one statement only.
ALTER TABLE "EstimateVersion" DISABLE TRIGGER estimate_version_sent_update_guard;
UPDATE "EstimateVersion" SET "discountReasonOnPdf" = true WHERE "sentAt" IS NOT NULL AND "discountReason" IS NOT NULL;
ALTER TABLE "EstimateVersion" ENABLE TRIGGER estimate_version_sent_update_guard;

-- ── Data: a client's portal account is on every project of theirs ──
-- Projects or accounts made before this release may miss it, and the portal then showed nothing.
INSERT INTO "ProjectMember" ("projectId", "userId", "role")
SELECT p."id", c."portalUserId", 'CLIENT'::"ProjectMemberRole"
  FROM "Project" p
  JOIN "Client" c ON c."id" = p."clientId"
 WHERE c."portalUserId" IS NOT NULL AND p."status" <> 'CANCELLED'
ON CONFLICT DO NOTHING;
