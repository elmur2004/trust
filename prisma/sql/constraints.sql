-- Readable catalogue of the raw SQL that Prisma cannot express (CHECK constraints, partial unique indexes,
-- triggers). It MIRRORS what is already in prisma/migrations/*/migration.sql — it is not executed by itself.
-- Workflow for a new constraint: prisma migrate dev --create-only --name <name> → append the raw SQL to that
-- new migration.sql → append the same SQL here under a dated heading → prisma migrate dev.
-- Never edit an applied migration; later sections may supersede earlier ones (CREATE OR REPLACE FUNCTION).
-- See .claude/skills/prisma-migration/SKILL.md

-- ═════════════════════════════════════════════════════════════════════════════
-- 2026-11-28 · 20261128212802_init
-- ═════════════════════════════════════════════════════════════════════════════

-- Roles: User.role is a string (Better Auth admin plugin writes strings); keep it inside enum Role
ALTER TABLE "user" ADD CONSTRAINT user_role_valid
  CHECK ("role" IN ('OWNER','MANAGER','ACCOUNTANT','SITE_ENGINEER','STOREKEEPER','DESIGNER','CLIENT'));

-- Stock: never negative, quantities positive
ALTER TABLE "StockBalance"  ADD CONSTRAINT stock_balance_non_negative CHECK ("onHand" >= 0);
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_qty_positive CHECK ("qty" > 0 AND "qtyBase" > 0);

-- Custody amounts positive
ALTER TABLE "CustodyTransaction" ADD CONSTRAINT custody_amount_positive CHECK ("amount" > 0);

-- Payments / allocations positive
ALTER TABLE "ClientPayment"     ADD CONSTRAINT client_payment_positive CHECK ("amount" > 0);
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT allocation_positive    CHECK ("amount" > 0);

-- Percentages sane
ALTER TABLE "EstimateVersion" ADD CONSTRAINT supervision_pct_range CHECK ("supervisionPct" >= 0 AND "supervisionPct" <= 100);

-- One open approval request per subject
CREATE UNIQUE INDEX approval_one_open_per_subject
  ON "ApprovalRequest" ("subjectType", "subjectId")
  WHERE "status" = 'PENDING';

-- One open attendance session per user (not checked out)
CREATE UNIQUE INDEX attendance_one_open_session_per_user
  ON "AttendanceSession" ("userId")
  WHERE "checkOutAt" IS NULL;

-- One active portal lock per project
CREATE UNIQUE INDEX portal_lock_one_active_per_project
  ON "PortalLock" ("projectId")
  WHERE "releasedAt" IS NULL;

-- Payroll lines immutable once the run is LOCKED (defence in depth; services also enforce)
CREATE OR REPLACE FUNCTION forbid_locked_payroll_change() RETURNS trigger AS $$
DECLARE run_status text;
BEGIN
  SELECT r."status" INTO run_status
  FROM "Payslip" p JOIN "PayrollRun" r ON r."id" = p."runId"
  WHERE p."id" = COALESCE(NEW."payslipId", OLD."payslipId");
  IF run_status IN ('LOCKED', 'PAID') THEN
    RAISE EXCEPTION 'Payroll run is locked';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;

CREATE TRIGGER payslip_line_lock_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "PayslipLine"
  FOR EACH ROW EXECUTE FUNCTION forbid_locked_payroll_change();

-- Chat realtime: notify on new message (SSE route LISTENs on 'chat_message')
CREATE OR REPLACE FUNCTION notify_chat_message() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify('chat_message', json_build_object('conversationId', NEW."conversationId", 'id', NEW."id")::text);
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER message_notify AFTER INSERT ON "Message"
  FOR EACH ROW EXECUTE FUNCTION notify_chat_message();

-- ═════════════════════════════════════════════════════════════════════════════
-- 2026-11-28 · 20261128215224_phase0_schema_hardening
-- (supersedes forbid_locked_payroll_change() from init)
-- ═════════════════════════════════════════════════════════════════════════════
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

-- ═════════════════════════════════════════════════════════════════════════════
-- 2026-11-28 · 20261128224538_phase0_schema_guards
-- (supersedes from 20261128215224_phase0_schema_hardening: forbid_locked_payroll_run_change,
--  forbid_locked_payslip_change, forbid_locked_payroll_change, assert_estimate_version_editable,
--  forbid_sent_estimate_child_change, forbid_sent_estimate_line_change, forbid_sent_estimate_component_change,
--  forbid_posted_stock_movement_change, forbid_issued_invoice_change, forbid_issued_invoice_line_change)
-- ═════════════════════════════════════════════════════════════════════════════
-- Corrections to the hardening section above (that migration is applied and is not edited):
--   · the "immutable:" → HTTP 423 mapping lives in src/lib/http/problem.ts, not src/lib/errors.ts;
--   · "Parent rows are read FOR SHARE" is superseded: the guards below read parents FOR NO KEY UPDATE.
-- Prisma-generated part of this migration (not repeated here): real FKs with ON DELETE RESTRICT (+ indexes) for
-- Material.baseUnitId, CatalogItem.unitId, StockMovement.unitId, StockMovement.purchaseRequestId,
-- PurchaseRequestLine.materialId, PurchaseRequestLine.unitId, PortalLock.invoiceId; PayrollDispute.payslipId
-- changed from ON DELETE CASCADE to RESTRICT.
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

-- ═════════════════════════════════════════════════════════════════════════════
-- 2026-11-28 · 20261128231720_phase0_ledger_integrity
-- (supersedes from 20261128224538_phase0_schema_guards: check_payment_allocation, check_stock_movement_links,
--  forbid_locked_payroll_run_change, forbid_frozen_payroll_run_insert, forbid_sent_estimate_version_change,
--  forbid_decided_custody_tx_change; drops CHECK stock_movement_counterpart_link (replaced by
--  stock_movement_transfer_in_link) and re-creates trigger payment_allocation_guard to cover DELETE)
-- ═════════════════════════════════════════════════════════════════════════════
-- Source: ledger-money and schema reviews of 20261128224538_phase0_schema_guards.
-- Prisma-generated part of this migration (not repeated here): CustodyTransaction.status default APPROVED →
-- PENDING; real FKs with ON DELETE RESTRICT (+ indexes) for PortalLock.suggestionId → LockSuggestion and
-- PortalLock.releasedByPaymentId → ClientPayment. CustodyTransaction.settlementId stays a soft reference: there
-- is no settlement model yet.
-- Left to the services (not enforced here): an allocation not exceeding the invoice's open amount;
-- ProjectCostEntry and AuditLog immutability.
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

-- ═════════════════════════════ phase1_catalog (20261129100000) ═════════════════════════════
-- CREATE EXTENSION IF NOT EXISTS pg_trgm;  (GIN trigram indexes on searchKey are declared in schema.prisma)

-- Prices, rates and BOM numbers
ALTER TABLE "MaterialPrice"          ADD CONSTRAINT material_price_non_negative     CHECK ("unitPrice" >= 0);
ALTER TABLE "LaborRate"              ADD CONSTRAINT labor_rate_non_negative         CHECK ("unitRate" >= 0);
ALTER TABLE "CatalogItem"            ADD CONSTRAINT catalog_item_fixed_price_non_negative CHECK ("fixedUnitPrice" IS NULL OR "fixedUnitPrice" >= 0);
ALTER TABLE "Material"               ADD CONSTRAINT material_waste_pct_range        CHECK ("defaultWastePct" >= 0 AND "defaultWastePct" <= 100);
ALTER TABLE "ItemComponent"          ADD CONSTRAINT item_component_waste_pct_range  CHECK ("wastePct" IS NULL OR ("wastePct" >= 0 AND "wastePct" <= 100));
ALTER TABLE "ItemComponent"          ADD CONSTRAINT item_component_qty_positive     CHECK ("qtyPerUnit" > 0);
ALTER TABLE "MaterialUnitConversion" ADD CONSTRAINT unit_conversion_factor_positive CHECK ("factor" > 0);
ALTER TABLE "MaterialUnitConversion" ADD CONSTRAINT unit_conversion_distinct_units  CHECK ("fromUnitId" <> "toUnitId");
ALTER TABLE "Contractor"             ADD CONSTRAINT contractor_rating_range         CHECK ("rating" IS NULL OR "rating" BETWEEN 1 AND 5);
ALTER TABLE "ItemBundle"             ADD CONSTRAINT item_bundle_ratio_positive      CHECK ("qtyRatio" > 0);
ALTER TABLE "ItemBundle"             ADD CONSTRAINT item_bundle_not_self            CHECK ("parentItemId" <> "childItemId");
ALTER TABLE "ItemCategory"           ADD CONSTRAINT item_category_not_self          CHECK ("parentId" IS NULL OR "parentId" <> "id");
ALTER TABLE "CatalogItem"            ADD CONSTRAINT catalog_item_code_not_blank     CHECK ("code" IS NULL OR btrim("code") <> '');
ALTER TABLE "Material"               ADD CONSTRAINT material_code_not_blank         CHECK ("code" IS NULL OR btrim("code") <> '');

-- Price history is insert-only: sent estimate lines keep materialPriceId / laborRateId as their price source,
-- so a price row must never change or disappear. A correction is a newer row (same effectiveFrom → newest createdAt wins).
CREATE OR REPLACE FUNCTION forbid_price_history_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'immutable: % row % is price history; add a newer price instead', TG_TABLE_NAME, OLD."id";
END $$ LANGUAGE plpgsql;

CREATE TRIGGER material_price_insert_only
  BEFORE UPDATE OR DELETE ON "MaterialPrice"
  FOR EACH ROW EXECUTE FUNCTION forbid_price_history_change();

CREATE TRIGGER labor_rate_insert_only
  BEFORE UPDATE OR DELETE ON "LaborRate"
  FOR EACH ROW EXECUTE FUNCTION forbid_price_history_change();

-- phase1_catalog_restrict (20261129101000): FKs only — MaterialPrice.regionId/supplierId, LaborRate.regionId/contractorId and
-- ItemCategory.parentId are ON DELETE RESTRICT (see schema.prisma).

-- ═════════════════════════════ phase2_estimates (20261129120000) ═════════════════════════════
-- Supersedes assert_estimate_version_editable, forbid_sent_estimate_version_change and
-- forbid_sent_estimate_version_delete from earlier sections. FKs EstimateLine.laborRateId → LaborRate,
-- EstimateLineComponent.materialPriceId → MaterialPrice, EstimateVersion.decisionEvidenceAssetId → MediaAsset (Restrict).

-- Money and reasons on estimate versions / lines / components
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_discount_non_negative CHECK ("discountAmount" >= 0);
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_totals_non_negative
  CHECK ("subtotalMaterials" >= 0 AND "subtotalLabor" >= 0 AND "directCost" >= 0 AND "supervisionAmount" >= 0
         AND "taxAmount" >= 0 AND "grandTotal" >= 0);
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_reasons_not_blank
  CHECK (("discountReason" IS NULL OR btrim("discountReason") <> '')
     AND ("rejectedReason" IS NULL OR btrim("rejectedReason") <> ''));
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_edit_revision_non_negative CHECK ("editRevision" >= 0);
-- A decision (ACCEPTED/REJECTED) carries its channel, who decided/recorded it and when.
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_decision_provenance
  CHECK (("status" NOT IN ('ACCEPTED', 'REJECTED')) OR ("decisionChannel" IS NOT NULL AND "decidedById" IS NOT NULL));
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_rejected_at
  CHECK (("status" <> 'REJECTED') OR ("rejectedAt" IS NOT NULL AND "rejectedReason" IS NOT NULL));

ALTER TABLE "EstimateLine" ADD CONSTRAINT estimate_line_costs_non_negative
  CHECK ("laborUnitCostSnapshot" >= 0 AND "materialUnitCostSnapshot" >= 0 AND "computedUnitPrice" >= 0
         AND "lineTotal" >= 0 AND ("overrideUnitPrice" IS NULL OR "overrideUnitPrice" >= 0));
ALTER TABLE "EstimateLine" ADD CONSTRAINT estimate_line_override_reason_not_blank
  CHECK ("overrideReason" IS NULL OR btrim("overrideReason") <> '');
ALTER TABLE "EstimateLine" ADD CONSTRAINT estimate_line_description_not_blank CHECK (btrim("descriptionSnapshotAr") <> '');

ALTER TABLE "EstimateLineComponent" ADD CONSTRAINT estimate_line_component_values
  CHECK ("qtyPerUnit" > 0 AND "wastePct" >= 0 AND "wastePct" <= 100 AND "unitPriceSnapshot" >= 0
         AND "totalQty" >= 0 AND "totalCost" >= 0);

-- At most one open version (DRAFT / IN_REVIEW / APPROVED_INTERNAL) per estimate.
CREATE UNIQUE INDEX estimate_one_open_version
  ON "EstimateVersion" ("estimateId")
  WHERE "status" IN ('DRAFT', 'IN_REVIEW', 'APPROVED_INTERNAL');

-- Children are frozen once the version is in review, approved, or sent (the approved content is what gets sent).
-- "Return for changes" moves the header back to DRAFT first; that unfreezes the children again.
CREATE OR REPLACE FUNCTION assert_estimate_version_editable(version_id text) RETURNS void AS $$
DECLARE st text; sent timestamptz;
BEGIN
  IF version_id IS NULL THEN RETURN; END IF;
  SELECT v."status"::text, v."sentAt" INTO st, sent
  FROM "EstimateVersion" v WHERE v."id" = version_id
  FOR NO KEY UPDATE;
  -- NOT FOUND → the version is being deleted in this transaction (cascade from a draft); allow.
  IF NOT FOUND THEN RETURN; END IF;
  IF sent IS NOT NULL OR st IN ('SENT', 'ACCEPTED') THEN
    RAISE EXCEPTION 'immutable: estimate version % has been sent; create a new version', version_id;
  END IF;
  IF st IN ('IN_REVIEW', 'APPROVED_INTERNAL') THEN
    RAISE EXCEPTION 'immutable: estimate version % is %; return it for changes before editing', version_id, st;
  END IF;
END $$ LANGUAGE plpgsql;

-- EstimateVersion header.
--   Before sending: IN_REVIEW → APPROVED_INTERNAL | DRAFT, APPROVED_INTERNAL → SENT | DRAFT; while IN_REVIEW or
--   APPROVED_INTERNAL the content columns cannot change (only status/submittedAt/pdfAssetIds/editRevision, plus the
--   send columns sentAt/contentHash/validUntil on the move to SENT). DRAFT → IN_REVIEW only (not straight to SENT).
--   After sending (unchanged rules from phase0_ledger_integrity, plus the decision provenance columns): sentAt never
--   changes; SENT → ACCEPTED | REJECTED | SUPERSEDED | EXPIRED, REJECTED | EXPIRED → SUPERSEDED; ACCEPTED is final;
--   decision columns (acceptedAt, acceptedById, rejectedReason, rejectedAt, decisionChannel, decidedById,
--   decisionEvidenceAssetId) are set once, together with ACCEPTED/REJECTED; pdfAssetIds may change.
CREATE OR REPLACE FUNCTION forbid_sent_estimate_version_change() RETURNS trigger AS $$
DECLARE
  decision_cols text[] := ARRAY['acceptedAt', 'acceptedById', 'rejectedReason', 'rejectedAt', 'decisionChannel',
                                'decidedById', 'decisionEvidenceAssetId'];
  c text;
BEGIN
  IF OLD."sentAt" IS NULL THEN
    IF NEW."status" = OLD."status" AND OLD."status" = 'DRAFT' THEN RETURN NEW; END IF;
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
    -- moving back to DRAFT unfreezes; otherwise the reviewed content must stay as it is
    IF NEW."status" = 'DRAFT' THEN RETURN NEW; END IF;
    IF (to_jsonb(NEW) - 'status' - 'submittedAt' - 'pdfAssetIds' - 'editRevision' - 'sentAt' - 'contentHash' - 'validUntil')
       <> (to_jsonb(OLD) - 'status' - 'submittedAt' - 'pdfAssetIds' - 'editRevision' - 'sentAt' - 'contentHash' - 'validUntil') THEN
      RAISE EXCEPTION 'immutable: estimate version % is %; return it for changes before editing', OLD."id", OLD."status";
    END IF;
    IF NEW."status" <> 'SENT' AND (NEW."contentHash" IS DISTINCT FROM OLD."contentHash" OR NEW."validUntil" IS DISTINCT FROM OLD."validUntil") THEN
      RAISE EXCEPTION 'immutable: estimate version % : contentHash and validUntil are written when sending', OLD."id";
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
  IF ((NEW."acceptedAt" IS DISTINCT FROM OLD."acceptedAt" OR NEW."acceptedById" IS DISTINCT FROM OLD."acceptedById")
      AND NEW."status" <> 'ACCEPTED')
     OR ((NEW."rejectedReason" IS DISTINCT FROM OLD."rejectedReason" OR NEW."rejectedAt" IS DISTINCT FROM OLD."rejectedAt")
      AND NEW."status" <> 'REJECTED') THEN
    RAISE EXCEPTION 'immutable: estimate version % : acceptance details go with ACCEPTED, the rejection with REJECTED', OLD."id";
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'pdfAssetIds' - 'acceptedAt' - 'acceptedById' - 'rejectedReason' - 'rejectedAt'
        - 'decisionChannel' - 'decidedById' - 'decisionEvidenceAssetId')
     <> (to_jsonb(OLD) - 'status' - 'pdfAssetIds' - 'acceptedAt' - 'acceptedById' - 'rejectedReason' - 'rejectedAt'
        - 'decisionChannel' - 'decidedById' - 'decisionEvidenceAssetId') THEN
    RAISE EXCEPTION 'immutable: estimate version % has been sent; only status, the client decision and PDF fields can change', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- A version in review / approved cannot be deleted either (sent ones already could not).
CREATE OR REPLACE FUNCTION forbid_sent_estimate_version_delete() RETURNS trigger AS $$
BEGIN
  IF OLD."sentAt" IS NOT NULL OR OLD."status" IN ('IN_REVIEW', 'APPROVED_INTERNAL', 'SENT', 'ACCEPTED') THEN
    RAISE EXCEPTION 'immutable: estimate version % is %; it cannot be deleted', OLD."id", OLD."status";
  END IF;
  RETURN OLD;
END $$ LANGUAGE plpgsql;

-- phase2_estimates_checks (20261129121000)
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_hash_iff_sent
  CHECK (("sentAt" IS NULL) = ("contentHash" IS NULL));
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_accepted_columns
  CHECK ((("status" = 'ACCEPTED') = ("acceptedAt" IS NOT NULL)) AND (("status" = 'ACCEPTED') = ("acceptedById" IS NOT NULL)));
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_rejected_columns
  CHECK ("status" IN ('REJECTED', 'SUPERSEDED') OR ("rejectedReason" IS NULL AND "rejectedAt" IS NULL));
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_decision_columns
  CHECK ("status" IN ('ACCEPTED', 'REJECTED', 'SUPERSEDED')
         OR ("decisionChannel" IS NULL AND "decidedById" IS NULL AND "decisionEvidenceAssetId" IS NULL));
-- Note: decisionEvidenceAssetId may still be attached after the decision (late upload of the signed paper).

-- ═════════════════════════════ phase3_crm_quotations (20261129140000) ═════════════════════════════
-- Supersedes forbid_sent_estimate_version_change (adds the send snapshot columns).

-- Clients and visits
ALTER TABLE "Client" ADD CONSTRAINT client_lost_has_reason CHECK (("stage" = 'LOST') = ("lostReasonCode" IS NOT NULL));
ALTER TABLE "SiteVisit" ADD CONSTRAINT site_visit_done_has_time CHECK (("status" = 'DONE') = ("doneAt" IS NOT NULL));
ALTER TABLE "SiteVisit" ADD CONSTRAINT site_visit_cancel_has_reason CHECK ("status" <> 'CANCELLED' OR "cancelReason" IS NOT NULL);

-- Services price list
ALTER TABLE "Service" ADD CONSTRAINT service_price_non_negative CHECK ("defaultPrice" >= 0);
ALTER TABLE "Service" ADD CONSTRAINT service_free_is_zero CHECK (NOT "isFree" OR "defaultPrice" = 0);

-- Money on quotations and invoices (totals come from money.ts: round each line, sum, minus discount)
ALTER TABLE "QuotationLine" ADD CONSTRAINT quotation_line_money CHECK ("qty" > 0 AND "unitPrice" >= 0 AND "lineTotal" >= 0);
ALTER TABLE "InvoiceLine" ADD CONSTRAINT invoice_line_money CHECK ("unitPrice" >= 0 AND "lineTotal" >= 0);
ALTER TABLE "Quotation" ADD CONSTRAINT quotation_totals
  CHECK ("discount" >= 0 AND "discount" <= "subtotal" AND "total" = "subtotal" - "discount");
ALTER TABLE "Quotation" ADD CONSTRAINT quotation_discount_has_reason
  CHECK ("discount" = 0 OR ("discountReason" IS NOT NULL AND btrim("discountReason") <> ''));
ALTER TABLE "Invoice" ADD CONSTRAINT invoice_totals
  CHECK ("discount" >= 0 AND "discount" <= "subtotal" AND "total" = "subtotal" - "discount");

-- Quotation status columns go together with their status
ALTER TABLE "Quotation" ADD CONSTRAINT quotation_sent_columns
  CHECK (("status" = 'DRAFT') = ("sentAt" IS NULL)
     AND ("sentAt" IS NULL OR ("contentHash" IS NOT NULL AND "billToNameSnapshot" IS NOT NULL)));
ALTER TABLE "Quotation" ADD CONSTRAINT quotation_accepted_columns
  CHECK (("status" IN ('ACCEPTED', 'INVOICED')) = ("acceptedAt" IS NOT NULL));
ALTER TABLE "Quotation" ADD CONSTRAINT quotation_rejected_columns
  CHECK (("status" = 'REJECTED') = ("rejectedAt" IS NOT NULL) AND ("status" <> 'REJECTED' OR "rejectReason" IS NOT NULL));
ALTER TABLE "Quotation" ADD CONSTRAINT quotation_not_self_replaced CHECK ("replacedById" IS NULL OR "replacedById" <> "id");

-- Quotation header: inserted as DRAFT; never deleted; once SENT only status (forward), the decision columns (set once),
-- pdfAssetId and replacedById may change. Transitions: DRAFT → SENT; SENT → ACCEPTED | REJECTED | EXPIRED;
-- ACCEPTED → INVOICED.
CREATE OR REPLACE FUNCTION forbid_sent_quotation_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'immutable: quotation % cannot be created as %; insert it as DRAFT', NEW."id", NEW."status";
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: quotation % cannot be deleted (numbers stay gapless)', OLD."id";
  END IF;
  IF NEW."status" <> OLD."status" AND NOT (
       (OLD."status" = 'DRAFT' AND NEW."status" = 'SENT')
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

CREATE TRIGGER quotation_sent_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "Quotation"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_quotation_change();

-- QuotationLine: only while the (old and new) parent quotation is DRAFT; the parent is locked FOR NO KEY UPDATE
-- (same pattern as estimates: writers of one quotation are serialised, no FOR SHARE deadlock).
CREATE OR REPLACE FUNCTION forbid_sent_quotation_line_change() RETURNS trigger AS $$
DECLARE st text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."quotationId" IS DISTINCT FROM OLD."quotationId" THEN
    RAISE EXCEPTION 'immutable: quotation line % cannot move to another quotation', OLD."id";
  END IF;
  SELECT q."status"::text INTO st FROM "Quotation" q
    WHERE q."id" = CASE WHEN TG_OP = 'DELETE' THEN OLD."quotationId" ELSE NEW."quotationId" END
    FOR NO KEY UPDATE;
  IF FOUND AND st <> 'DRAFT' THEN
    RAISE EXCEPTION 'immutable: quotation is %; its lines cannot change', st;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER quotation_line_sent_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "QuotationLine"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_quotation_line_change();

-- Estimates (ledger review of phase 2): the document snapshot (title, area, region name, bill-to) is written in the
-- send UPDATE and then frozen like the rest of the header. Only the pre-send branch changes: the move to SENT may also
-- set the snapshot columns. A sent version carries its title snapshot.
-- (the migration backfills versions sent before it, with the update guard disabled for that one statement)
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_sent_has_snapshot
  CHECK ("sentAt" IS NULL OR "titleSnapshot" IS NOT NULL);

CREATE OR REPLACE FUNCTION forbid_sent_estimate_version_change() RETURNS trigger AS $$
DECLARE
  decision_cols text[] := ARRAY['acceptedAt', 'acceptedById', 'rejectedReason', 'rejectedAt', 'decisionChannel',
                                'decidedById', 'decisionEvidenceAssetId'];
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
        - 'decisionChannel' - 'decidedById' - 'decisionEvidenceAssetId')
     <> (to_jsonb(OLD) - 'status' - 'pdfAssetIds' - 'acceptedAt' - 'acceptedById' - 'rejectedReason' - 'rejectedAt'
        - 'decisionChannel' - 'decidedById' - 'decisionEvidenceAssetId') THEN
    RAISE EXCEPTION 'immutable: estimate version % has been sent; only status, the client decision and PDF fields can change', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- phase3_quotation_checks (20261129141000): QuotationLine.serviceId ON DELETE RESTRICT, plus
ALTER TABLE "Quotation" ADD CONSTRAINT quotation_decided_by_with_decision
  CHECK (("status" IN ('ACCEPTED', 'REJECTED', 'INVOICED')) = ("decidedById" IS NOT NULL));
ALTER TABLE "Quotation" ADD CONSTRAINT quotation_reject_reason_only_rejected
  CHECK ("status" = 'REJECTED' OR "rejectReason" IS NULL);
ALTER TABLE "Quotation" ADD CONSTRAINT quotation_replaced_only_rejected
  CHECK ("replacedById" IS NULL OR "status" = 'REJECTED');
ALTER TABLE "Quotation" ADD CONSTRAINT quotation_hash_iff_sent
  CHECK (("sentAt" IS NULL) = ("contentHash" IS NULL) AND ("sentAt" IS NULL OR "sentById" IS NOT NULL));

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

-- ═════════════════════════════ phase4_stock_value (20261129162000) ═════════════════════════════
-- Moving-average stock value per (store, material) (ledger-money review B1, 2026-11-29): transfers out and
-- returns to supplier are costed at value × qty / onHand of what is actually in the store, not at the average of
-- everything ever received. Backfill existing rows at their average incoming cost (dev data only).
UPDATE "StockBalance" b SET "value" = LEAST(
    round(b."onHand" * COALESCE(src.cost / NULLIF(src.qty, 0), 0), 2),
    9999999999.99)
FROM (
  SELECT m."storeId", m."materialId",
         SUM(COALESCE(m."totalCost", 0)) AS cost, SUM(m."qtyBase") AS qty
  FROM "StockMovement" m
  WHERE m."status" = 'POSTED' AND m."type" IN ('RECEIPT', 'TRANSFER_IN')
  GROUP BY 1, 2
) src
WHERE src."storeId" = b."storeId" AND src."materialId" = b."materialId" AND b."onHand" > 0;

ALTER TABLE "StockBalance" ADD CONSTRAINT stock_balance_value_range
  CHECK ("value" >= 0 AND ("onHand" <> 0 OR "value" = 0));

-- ═════════════════════════════ phase5_attendance (20261129180000) ═════════════════════════════
-- docs/modules/06-attendance-geofence.md, docs/plans/phase-5.md. Guards raise "immutable: …" (→ 423).

-- ── AttendanceChallenge: one-time nonce; only usedAt changes (once) ──
ALTER TABLE "AttendanceChallenge" ADD CONSTRAINT attendance_challenge_ping_link
  CHECK (("kind" = 'PING') = ("pingId" IS NOT NULL));
ALTER TABLE "AttendanceChallenge" ADD CONSTRAINT attendance_challenge_session_link
  CHECK ("kind" = 'CHECK_IN' OR "sessionId" IS NOT NULL);
ALTER TABLE "AttendanceChallenge" ADD CONSTRAINT attendance_challenge_expiry
  CHECK ("expiresAt" > "createdAt");

CREATE OR REPLACE FUNCTION guard_attendance_challenge() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."usedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'immutable: challenge % cannot be created used', NEW."nonce";
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    -- purge of old challenges only (the evidence lives in GeofenceCheck)
    IF OLD."expiresAt" > now() - interval '1 day' THEN
      RAISE EXCEPTION 'immutable: challenge % is recent; it cannot be deleted', OLD."nonce";
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."usedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'immutable: challenge % was already used', OLD."nonce";
  END IF;
  IF (to_jsonb(NEW) - 'usedAt') <> (to_jsonb(OLD) - 'usedAt') THEN
    RAISE EXCEPTION 'immutable: challenge % : only usedAt can change', OLD."nonce";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER attendance_challenge_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "AttendanceChallenge"
  FOR EACH ROW EXECUTE FUNCTION guard_attendance_challenge();

-- ── GeofenceCheck: evidence, insert-only except sessionId set once ──
ALTER TABLE "GeofenceCheck" ADD CONSTRAINT geofence_check_position
  CHECK ("result" = 'REJECTED' OR ("bestLat" IS NOT NULL AND "bestLng" IS NOT NULL AND "distanceM" IS NOT NULL));
ALTER TABLE "GeofenceCheck" ADD CONSTRAINT geofence_check_ping_link
  CHECK (("kind" = 'PING') = ("pingId" IS NOT NULL));

CREATE OR REPLACE FUNCTION guard_geofence_check() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: geofence check % is evidence; it cannot be deleted', OLD."id";
  END IF;
  IF OLD."sessionId" IS NOT NULL AND NEW."sessionId" IS DISTINCT FROM OLD."sessionId" THEN
    RAISE EXCEPTION 'immutable: geofence check % is linked to its session', OLD."id";
  END IF;
  IF (to_jsonb(NEW) - 'sessionId') <> (to_jsonb(OLD) - 'sessionId') THEN
    RAISE EXCEPTION 'immutable: geofence check % is evidence; only the session link can be set', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER geofence_check_guard
  BEFORE UPDATE OR DELETE ON "GeofenceCheck"
  FOR EACH ROW EXECUTE FUNCTION guard_geofence_check();

-- ── AttendanceSession ──
ALTER TABLE "AttendanceSession" ADD CONSTRAINT attendance_session_checkout_group
  CHECK (("checkOutAt" IS NOT NULL OR ("checkOutLat" IS NULL AND "checkOutLng" IS NULL AND "checkOutAccuracy" IS NULL
                                      AND "checkOutDistance" IS NULL AND NOT "autoClosed" AND "closedById" IS NULL))
         AND ("checkOutAt" IS NULL OR "autoClosed" OR "closedById" IS NOT NULL
              OR ("checkOutLat" IS NOT NULL AND "checkOutLng" IS NOT NULL AND "checkOutAccuracy" IS NOT NULL
                  AND "checkOutDistance" IS NOT NULL))
         AND (NOT "autoClosed" OR "checkOutLat" IS NULL)
         AND ("closedById" IS NULL OR NULLIF(btrim("closeReason"), '') IS NOT NULL));
ALTER TABLE "AttendanceSession" ADD CONSTRAINT attendance_session_work_date
  CHECK ("workDate" = ("checkInAt" AT TIME ZONE 'Africa/Cairo')::date);

CREATE OR REPLACE FUNCTION guard_attendance_session() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."checkOutAt" IS NOT NULL THEN
      RAISE EXCEPTION 'immutable: session % must be created open', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: attendance session % cannot be deleted', OLD."id";
  END IF;
  IF NEW."userId" <> OLD."userId" OR NEW."projectId" <> OLD."projectId" OR NEW."workDate" <> OLD."workDate"
     OR NEW."checkInAt" <> OLD."checkInAt" OR NEW."checkInLat" <> OLD."checkInLat" OR NEW."checkInLng" <> OLD."checkInLng"
     OR NEW."checkInAccuracy" <> OLD."checkInAccuracy" OR NEW."checkInDistance" <> OLD."checkInDistance"
     OR NEW."checkInDeviceId" IS DISTINCT FROM OLD."checkInDeviceId"
     OR NEW."clientMutationId" IS DISTINCT FROM OLD."clientMutationId" THEN
    RAISE EXCEPTION 'immutable: session % : the check-in is evidence', OLD."id";
  END IF;
  IF OLD."checkOutAt" IS NOT NULL AND (
       NEW."checkOutAt" IS DISTINCT FROM OLD."checkOutAt" OR NEW."checkOutLat" IS DISTINCT FROM OLD."checkOutLat"
       OR NEW."checkOutLng" IS DISTINCT FROM OLD."checkOutLng" OR NEW."checkOutAccuracy" IS DISTINCT FROM OLD."checkOutAccuracy"
       OR NEW."checkOutDistance" IS DISTINCT FROM OLD."checkOutDistance" OR NEW."autoClosed" <> OLD."autoClosed"
       OR NEW."closedById" IS DISTINCT FROM OLD."closedById" OR NEW."closeReason" IS DISTINCT FROM OLD."closeReason"
       OR NEW."checkOutClientMutationId" IS DISTINCT FROM OLD."checkOutClientMutationId") THEN
    RAISE EXCEPTION 'immutable: session % is closed', OLD."id";
  END IF;
  IF OLD."flagged" AND NOT NEW."flagged" THEN
    RAISE EXCEPTION 'immutable: session % : a flag cannot be removed (decide the exception instead)', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER attendance_session_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "AttendanceSession"
  FOR EACH ROW EXECUTE FUNCTION guard_attendance_session();

-- ── LocationPing: timestamps follow the status; transitions forward only ──
ALTER TABLE "LocationPing" ADD CONSTRAINT location_ping_sent
  CHECK (("sentAt" IS NOT NULL) = ("status" NOT IN ('SCHEDULED', 'SKIPPED', 'CANCELLED'))
         AND ("sentAt" IS NULL) = ("okUntil" IS NULL) AND ("sentAt" IS NULL) = ("lateUntil" IS NULL));
ALTER TABLE "LocationPing" ADD CONSTRAINT location_ping_responded
  CHECK (("respondedAt" IS NOT NULL) = ("status" IN ('OK', 'LATE'))
         AND ("checkId" IS NOT NULL) = ("status" IN ('OK', 'LATE')));

CREATE OR REPLACE FUNCTION guard_location_ping() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'SCHEDULED' THEN
      RAISE EXCEPTION 'immutable: ping % must be created SCHEDULED', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: ping % cannot be deleted', OLD."id";
  END IF;
  IF NEW."status" = OLD."status" THEN
    IF (to_jsonb(NEW)) <> (to_jsonb(OLD)) THEN
      RAISE EXCEPTION 'immutable: ping % : fields change only with its status', OLD."id";
    END IF;
    RETURN NEW;
  END IF;
  IF NOT ((OLD."status" = 'SCHEDULED' AND NEW."status" IN ('SENT', 'SKIPPED', 'CANCELLED'))
          OR (OLD."status" = 'SENT' AND NEW."status" IN ('OK', 'LATE', 'MISSED', 'FAILED'))) THEN
    RAISE EXCEPTION 'immutable: ping % cannot move from % to %', OLD."id", OLD."status", NEW."status";
  END IF;
  IF NEW."sessionId" <> OLD."sessionId" OR NEW."scheduledAt" <> OLD."scheduledAt"
     OR (OLD."sentAt" IS NOT NULL AND (NEW."sentAt" <> OLD."sentAt" OR NEW."okUntil" <> OLD."okUntil" OR NEW."lateUntil" <> OLD."lateUntil")) THEN
    RAISE EXCEPTION 'immutable: ping % : schedule and send time are fixed', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER location_ping_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "LocationPing"
  FOR EACH ROW EXECUTE FUNCTION guard_location_ping();

-- ── Payroll lock: attendance evidence inside a LOCKED/PAID payroll period is frozen ──
CREATE OR REPLACE FUNCTION guard_attendance_payroll_lock() RETURNS trigger AS $$
DECLARE
  d date := COALESCE(NEW."workDate", OLD."workDate");
  run_id text;
BEGIN
  SELECT r."id" INTO run_id FROM "PayrollRun" r
  WHERE r."status" IN ('LOCKED', 'PAID') AND d BETWEEN r."periodFrom" AND r."periodTo"
  LIMIT 1 FOR SHARE;
  IF FOUND THEN
    RAISE EXCEPTION 'immutable: % on % belongs to locked payroll run %', TG_TABLE_NAME, d, run_id;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ── AttendanceDay ──
ALTER TABLE "AttendanceDay" ADD CONSTRAINT attendance_day_minutes
  CHECK ("workedMinutes" >= 0 AND "lateMinutes" >= 0 AND "earlyLeaveMinutes" >= 0 AND "travelMinutes" >= 0
         AND "exceptionsCount" >= 0);
ALTER TABLE "AttendanceDay" ADD CONSTRAINT attendance_day_times
  CHECK (("lastOut" IS NULL OR "firstIn" IS NULL OR "lastOut" >= "firstIn")
         AND ("status" NOT IN ('PRESENT', 'LATE') OR "firstIn" IS NOT NULL));
CREATE TRIGGER attendance_day_payroll_lock
  BEFORE INSERT OR UPDATE OR DELETE ON "AttendanceDay"
  FOR EACH ROW EXECUTE FUNCTION guard_attendance_payroll_lock();

-- ── AttendanceException: decided once, never deleted, frozen inside a locked payroll period ──
ALTER TABLE "AttendanceException" ADD CONSTRAINT attendance_exception_severity CHECK ("severity" BETWEEN 1 AND 3);
ALTER TABLE "AttendanceException" ADD CONSTRAINT attendance_exception_decision
  CHECK (("status" = 'OPEN') = ("resolvedAt" IS NULL)
         AND ("resolvedAt" IS NULL) = ("resolutionKind" IS NULL)
         AND ("resolvedById" IS NULL OR "resolvedAt" IS NOT NULL)
         AND ("resolutionKind" IS NULL OR "resolutionKind" = 'AUTO_CLEARED' OR "resolvedById" IS NOT NULL)
         AND ("status" = 'CONFIRMED') = COALESCE("resolutionKind" = 'CONFIRM', false));

CREATE OR REPLACE FUNCTION guard_attendance_exception() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'OPEN' THEN
      RAISE EXCEPTION 'immutable: exception % must be created OPEN', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: exception % cannot be deleted', OLD."id";
  END IF;
  IF OLD."status" <> 'OPEN' THEN
    RAISE EXCEPTION 'immutable: exception % was decided (%)', OLD."id", OLD."status";
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'resolvedById' - 'resolvedAt' - 'resolutionKind' - 'resolution' - 'detail')
     <> (to_jsonb(OLD) - 'status' - 'resolvedById' - 'resolvedAt' - 'resolutionKind' - 'resolution' - 'detail') THEN
    RAISE EXCEPTION 'immutable: exception % : only the decision (and its detail) can change', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER attendance_exception_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "AttendanceException"
  FOR EACH ROW EXECUTE FUNCTION guard_attendance_exception();
CREATE TRIGGER attendance_exception_payroll_lock
  BEFORE INSERT OR UPDATE OR DELETE ON "AttendanceException"
  FOR EACH ROW EXECUTE FUNCTION guard_attendance_payroll_lock();

-- ── MorningStatus, WorkSchedule, LeaveRecord, fingerprint, media ──
ALTER TABLE "MorningStatus" ADD CONSTRAINT morning_status_reason
  CHECK ("status" <> 'NO_WORK_TODAY' OR NULLIF(btrim("note"), '') IS NOT NULL);
ALTER TABLE "WorkSchedule" ADD CONSTRAINT work_schedule_weekend_days
  CHECK ("weekendDays" <@ ARRAY[0, 1, 2, 3, 4, 5, 6]);
ALTER TABLE "LeaveRecord" ADD CONSTRAINT leave_record_type
  CHECK ("type" IN ('ANNUAL', 'SICK', 'MISSION', 'UNPAID'));
ALTER TABLE "FingerprintImport" ADD CONSTRAINT fingerprint_import_period
  CHECK ("periodFrom" <= "periodTo" AND "rowCount" >= 0);
ALTER TABLE "MediaAsset" ADD CONSTRAINT media_selfie_internal
  CHECK ("kind" <> 'SELFIE' OR "visibility" = 'INTERNAL');

CREATE OR REPLACE FUNCTION guard_fingerprint_row() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: fingerprint row % is a raw import row', OLD."id";
  END IF;
  IF OLD."employeeId" IS NOT NULL AND NEW."employeeId" IS DISTINCT FROM OLD."employeeId" THEN
    RAISE EXCEPTION 'immutable: fingerprint row % is already mapped', OLD."id";
  END IF;
  IF (to_jsonb(NEW) - 'employeeId') <> (to_jsonb(OLD) - 'employeeId') THEN
    RAISE EXCEPTION 'immutable: fingerprint row % : only the employee mapping can be set', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER fingerprint_row_guard
  BEFORE UPDATE OR DELETE ON "FingerprintRow"
  FOR EACH ROW EXECUTE FUNCTION guard_fingerprint_row();

-- ═════════════════════════════ phase5_attendance_guards (20261129181000) ═════════════════════════════
-- Follow-up to 20261129180000_phase5_attendance (schema-guardian review, 2026-11-29).

-- Payroll lock: check the OLD and the NEW work date (a locked day cannot escape by moving its date), and lock every
-- overlapping run FOR SHARE before testing its status (a concurrent DISPUTE_WINDOW → LOCKED waits or is waited on).
CREATE OR REPLACE FUNCTION guard_attendance_payroll_lock() RETURNS trigger AS $$
DECLARE
  d date;
  r RECORD;
BEGIN
  FOREACH d IN ARRAY (CASE TG_OP
                        WHEN 'INSERT' THEN ARRAY[NEW."workDate"]::date[]
                        WHEN 'DELETE' THEN ARRAY[OLD."workDate"]::date[]
                        ELSE ARRAY[OLD."workDate", NEW."workDate"]::date[] END) LOOP
    FOR r IN SELECT p."id", p."status"::text AS status FROM "PayrollRun" p
             WHERE d BETWEEN p."periodFrom" AND p."periodTo" FOR SHARE LOOP
      IF r.status IN ('LOCKED', 'PAID') THEN
        RAISE EXCEPTION 'immutable: % on % belongs to locked payroll run %', TG_TABLE_NAME, d, r."id";
      END IF;
    END LOOP;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Leave records are the correction path until payroll locks (phase 5 Q11): frozen inside a locked period too.
CREATE OR REPLACE FUNCTION guard_leave_payroll_lock() RETURNS trigger AS $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT p."id", p."status"::text AS status FROM "PayrollRun" p
           WHERE (TG_OP <> 'INSERT' AND daterange(OLD."from", OLD."to", '[]') && daterange(p."periodFrom", p."periodTo", '[]'))
              OR (TG_OP <> 'DELETE' AND daterange(NEW."from", NEW."to", '[]') && daterange(p."periodFrom", p."periodTo", '[]'))
           FOR SHARE LOOP
    IF r.status IN ('LOCKED', 'PAID') THEN
      RAISE EXCEPTION 'immutable: leave record overlaps locked payroll run %', r."id";
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER leave_record_payroll_lock
  BEFORE INSERT OR UPDATE OR DELETE ON "LeaveRecord"
  FOR EACH ROW EXECUTE FUNCTION guard_leave_payroll_lock();

-- A ping is decided by one of its own passing attempts.
CREATE OR REPLACE FUNCTION guard_location_ping() RETURNS trigger AS $$
DECLARE
  c RECORD;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'SCHEDULED' THEN
      RAISE EXCEPTION 'immutable: ping % must be created SCHEDULED', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: ping % cannot be deleted', OLD."id";
  END IF;
  IF NEW."status" = OLD."status" THEN
    IF (to_jsonb(NEW)) <> (to_jsonb(OLD)) THEN
      RAISE EXCEPTION 'immutable: ping % : fields change only with its status', OLD."id";
    END IF;
    RETURN NEW;
  END IF;
  IF NOT ((OLD."status" = 'SCHEDULED' AND NEW."status" IN ('SENT', 'SKIPPED', 'CANCELLED'))
          OR (OLD."status" = 'SENT' AND NEW."status" IN ('OK', 'LATE', 'MISSED', 'FAILED'))) THEN
    RAISE EXCEPTION 'immutable: ping % cannot move from % to %', OLD."id", OLD."status", NEW."status";
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."sessionId" <> OLD."sessionId" OR NEW."scheduledAt" <> OLD."scheduledAt"
     OR (OLD."sentAt" IS NOT NULL AND (NEW."sentAt" <> OLD."sentAt" OR NEW."okUntil" <> OLD."okUntil" OR NEW."lateUntil" <> OLD."lateUntil")) THEN
    RAISE EXCEPTION 'immutable: ping % : schedule and send time are fixed', OLD."id";
  END IF;
  IF NEW."checkId" IS NOT NULL THEN
    SELECT g."pingId", g."result"::text AS result INTO c FROM "GeofenceCheck" g WHERE g."id" = NEW."checkId";
    IF NOT FOUND OR c."pingId" IS DISTINCT FROM NEW."id" OR c.result = 'REJECTED' THEN
      RAISE EXCEPTION 'immutable: ping % must be decided by one of its own passing answers', OLD."id";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Check-out group: an open session carries none of it; auto-close and manager close carry no position and exclude
-- each other; a manager close has a reason.
ALTER TABLE "AttendanceSession" DROP CONSTRAINT attendance_session_checkout_group;
ALTER TABLE "AttendanceSession" ADD CONSTRAINT attendance_session_checkout_group
  CHECK (("checkOutAt" IS NOT NULL OR ("checkOutLat" IS NULL AND "checkOutLng" IS NULL AND "checkOutAccuracy" IS NULL
                                      AND "checkOutDistance" IS NULL AND NOT "autoClosed" AND "closedById" IS NULL
                                      AND "closeReason" IS NULL AND "checkOutClientMutationId" IS NULL))
         AND NOT ("autoClosed" AND "closedById" IS NOT NULL)
         AND (NOT ("autoClosed" OR "closedById" IS NOT NULL)
              OR ("checkOutLat" IS NULL AND "checkOutLng" IS NULL AND "checkOutAccuracy" IS NULL AND "checkOutDistance" IS NULL))
         AND ("checkOutAt" IS NULL OR "autoClosed" OR "closedById" IS NOT NULL
              OR ("checkOutLat" IS NOT NULL AND "checkOutLng" IS NOT NULL AND "checkOutAccuracy" IS NOT NULL
                  AND "checkOutDistance" IS NOT NULL))
         AND ("closedById" IS NULL OR NULLIF(btrim("closeReason"), '') IS NOT NULL));

-- Session: id and createdAt are frozen too.
CREATE OR REPLACE FUNCTION guard_attendance_session() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."checkOutAt" IS NOT NULL THEN
      RAISE EXCEPTION 'immutable: session % must be created open', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: attendance session % cannot be deleted', OLD."id";
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."createdAt" <> OLD."createdAt"
     OR NEW."userId" <> OLD."userId" OR NEW."projectId" <> OLD."projectId" OR NEW."workDate" <> OLD."workDate"
     OR NEW."checkInAt" <> OLD."checkInAt" OR NEW."checkInLat" <> OLD."checkInLat" OR NEW."checkInLng" <> OLD."checkInLng"
     OR NEW."checkInAccuracy" <> OLD."checkInAccuracy" OR NEW."checkInDistance" <> OLD."checkInDistance"
     OR NEW."checkInDeviceId" IS DISTINCT FROM OLD."checkInDeviceId"
     OR NEW."clientMutationId" IS DISTINCT FROM OLD."clientMutationId" THEN
    RAISE EXCEPTION 'immutable: session % : the check-in is evidence', OLD."id";
  END IF;
  IF OLD."checkOutAt" IS NOT NULL AND (
       NEW."checkOutAt" IS DISTINCT FROM OLD."checkOutAt" OR NEW."checkOutLat" IS DISTINCT FROM OLD."checkOutLat"
       OR NEW."checkOutLng" IS DISTINCT FROM OLD."checkOutLng" OR NEW."checkOutAccuracy" IS DISTINCT FROM OLD."checkOutAccuracy"
       OR NEW."checkOutDistance" IS DISTINCT FROM OLD."checkOutDistance" OR NEW."autoClosed" <> OLD."autoClosed"
       OR NEW."closedById" IS DISTINCT FROM OLD."closedById" OR NEW."closeReason" IS DISTINCT FROM OLD."closeReason"
       OR NEW."checkOutClientMutationId" IS DISTINCT FROM OLD."checkOutClientMutationId") THEN
    RAISE EXCEPTION 'immutable: session % is closed', OLD."id";
  END IF;
  IF OLD."flagged" AND NOT NEW."flagged" THEN
    RAISE EXCEPTION 'immutable: session % : a flag cannot be removed (decide the exception instead)', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- A check joins a session of the same user and project.
CREATE OR REPLACE FUNCTION guard_geofence_check() RETURNS trigger AS $$
DECLARE
  s RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: geofence check % is evidence; it cannot be deleted', OLD."id";
  END IF;
  IF OLD."sessionId" IS NOT NULL AND NEW."sessionId" IS DISTINCT FROM OLD."sessionId" THEN
    RAISE EXCEPTION 'immutable: geofence check % is linked to its session', OLD."id";
  END IF;
  IF (to_jsonb(NEW) - 'sessionId') <> (to_jsonb(OLD) - 'sessionId') THEN
    RAISE EXCEPTION 'immutable: geofence check % is evidence; only the session link can be set', OLD."id";
  END IF;
  IF NEW."sessionId" IS NOT NULL THEN
    SELECT a."userId", a."projectId" INTO s FROM "AttendanceSession" a WHERE a."id" = NEW."sessionId";
    IF NOT FOUND OR s."userId" <> NEW."userId" OR s."projectId" <> NEW."projectId" THEN
      RAISE EXCEPTION 'immutable: geofence check % belongs to another user or site than session %', OLD."id", NEW."sessionId";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- An open exception carries no resolution text.
ALTER TABLE "AttendanceException" ADD CONSTRAINT attendance_exception_open_no_resolution
  CHECK ("status" <> 'OPEN' OR "resolution" IS NULL);

-- ═════════════════════════════ phase5_ping_cancel (20261129182000) ═════════════════════════════
-- Ledger review B5: a ping already SENT whose session closes (check-out at the site, manager close, auto-close)
-- is CANCELLED instead of expiring into PING_MISSED. CANCELLED may now carry the send time.
ALTER TABLE "LocationPing" DROP CONSTRAINT location_ping_sent;
ALTER TABLE "LocationPing" ADD CONSTRAINT location_ping_sent
  CHECK ((("status" IN ('SCHEDULED', 'SKIPPED')) AND "sentAt" IS NULL)
         OR ("status" IN ('SENT', 'OK', 'LATE', 'MISSED', 'FAILED') AND "sentAt" IS NOT NULL)
         OR "status" = 'CANCELLED')
  ;
ALTER TABLE "LocationPing" ADD CONSTRAINT location_ping_deadlines
  CHECK (("sentAt" IS NULL) = ("okUntil" IS NULL) AND ("sentAt" IS NULL) = ("lateUntil" IS NULL));

CREATE OR REPLACE FUNCTION guard_location_ping() RETURNS trigger AS $$
DECLARE
  c RECORD;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'SCHEDULED' THEN
      RAISE EXCEPTION 'immutable: ping % must be created SCHEDULED', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: ping % cannot be deleted', OLD."id";
  END IF;
  IF NEW."status" = OLD."status" THEN
    IF (to_jsonb(NEW)) <> (to_jsonb(OLD)) THEN
      RAISE EXCEPTION 'immutable: ping % : fields change only with its status', OLD."id";
    END IF;
    RETURN NEW;
  END IF;
  IF NOT ((OLD."status" = 'SCHEDULED' AND NEW."status" IN ('SENT', 'SKIPPED', 'CANCELLED'))
          OR (OLD."status" = 'SENT' AND NEW."status" IN ('OK', 'LATE', 'MISSED', 'FAILED', 'CANCELLED'))) THEN
    RAISE EXCEPTION 'immutable: ping % cannot move from % to %', OLD."id", OLD."status", NEW."status";
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."sessionId" <> OLD."sessionId" OR NEW."scheduledAt" <> OLD."scheduledAt"
     OR (OLD."sentAt" IS NOT NULL AND (NEW."sentAt" IS DISTINCT FROM OLD."sentAt" OR NEW."okUntil" IS DISTINCT FROM OLD."okUntil"
                                     OR NEW."lateUntil" IS DISTINCT FROM OLD."lateUntil")) THEN
    RAISE EXCEPTION 'immutable: ping % : schedule and send time are fixed', OLD."id";
  END IF;
  IF NEW."checkId" IS NOT NULL THEN
    SELECT g."pingId", g."result"::text AS result INTO c FROM "GeofenceCheck" g WHERE g."id" = NEW."checkId";
    IF NOT FOUND OR c."pingId" IS DISTINCT FROM NEW."id" OR c.result = 'REJECTED' THEN
      RAISE EXCEPTION 'immutable: ping % must be decided by one of its own passing answers', OLD."id";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ═════════════════════════════ phase6_tasks_reports_media (20261129190000) ═════════════════════════════
-- Tasks: one per template/assignee/day; state and quantities consistent; frozen once their report is reviewed.
CREATE UNIQUE INDEX task_template_day ON "Task" ("templateId", "assigneeId", "workDate") WHERE "templateId" IS NOT NULL;
ALTER TABLE "Task" ADD CONSTRAINT task_title CHECK (btrim("title") <> '');
ALTER TABLE "Task" ADD CONSTRAINT task_priority CHECK ("priority" BETWEEN 1 AND 3);
ALTER TABLE "Task" ADD CONSTRAINT task_blocked_reason
  CHECK ("status" <> 'BLOCKED' OR NULLIF(btrim("blockedReason"), '') IS NOT NULL);
ALTER TABLE "Task" ADD CONSTRAINT task_done_at CHECK (("status" = 'DONE') = ("completedAt" IS NOT NULL));
ALTER TABLE "Task" ADD CONSTRAINT task_qty
  CHECK (("expectedQty" IS NULL OR "expectedQty" >= 0) AND ("doneQty" IS NULL OR "doneQty" >= 0));

ALTER TABLE "TaskTemplate" ADD CONSTRAINT task_template_recurrence
  CHECK ("recurrence" ~ '^(DAILY|WEEKLY:[0-6](,[0-6])*)$');
ALTER TABLE "TaskTemplate" ADD CONSTRAINT task_template_period CHECK ("endsOn" IS NULL OR "endsOn" >= "startsOn");
ALTER TABLE "TaskTemplate" ADD CONSTRAINT task_template_title CHECK (btrim("title") <> '');
ALTER TABLE "TaskTemplate" ADD CONSTRAINT task_template_priority CHECK ("priority" BETWEEN 1 AND 3);

CREATE OR REPLACE FUNCTION guard_task() RETURNS trigger AS $$
DECLARE
  rs text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: task % cannot be deleted (cancel it)', OLD."id";
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" NOT IN ('TODO', 'IN_PROGRESS', 'DONE', 'BLOCKED') THEN
      RAISE EXCEPTION 'immutable: task % cannot be created %', NEW."id", NEW."status";
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."dailyReportId" IS NOT NULL THEN
    SELECT r."status"::text INTO rs FROM "DailyReport" r WHERE r."id" = OLD."dailyReportId";
    IF rs IN ('ACCEPTED', 'REJECTED') THEN
      RAISE EXCEPTION 'immutable: task % belongs to a reviewed report', OLD."id";
    END IF;
  END IF;
  IF OLD."status" = 'CANCELLED' THEN
    RAISE EXCEPTION 'immutable: task % is cancelled', OLD."id";
  END IF;
  IF NEW."projectId" <> OLD."projectId" OR NEW."createdById" <> OLD."createdById"
     OR NEW."templateId" IS DISTINCT FROM OLD."templateId" OR NEW."addedBySelf" <> OLD."addedBySelf"
     OR (OLD."clientMutationId" IS NOT NULL AND NEW."clientMutationId" IS DISTINCT FROM OLD."clientMutationId") THEN
    RAISE EXCEPTION 'immutable: task % : project, creator and origin are fixed', OLD."id";
  END IF;
  IF OLD."dailyReportId" IS NOT NULL AND NEW."dailyReportId" IS DISTINCT FROM OLD."dailyReportId" THEN
    RAISE EXCEPTION 'immutable: task % already belongs to a report', OLD."id";
  END IF;
  IF NEW."dailyReportId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "DailyReport" r WHERE r."id" = NEW."dailyReportId" AND r."projectId" = NEW."projectId"
         AND r."authorId" = NEW."assigneeId" AND r."workDate" = NEW."workDate") THEN
    RAISE EXCEPTION 'immutable: task % : report of another site, person or day', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER task_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "Task"
  FOR EACH ROW EXECUTE FUNCTION guard_task();

-- Daily reports: state machine, review provenance, frozen once reviewed, frozen inside locked payroll runs.
ALTER TABLE "DailyReport" ADD CONSTRAINT daily_report_flags CHECK ("flags" IS NOT NULL);
ALTER TABLE "DailyReport" ADD CONSTRAINT daily_report_incomplete_reason
  CHECK ("status" <> 'INCOMPLETE' OR NULLIF(btrim("incompleteReason"), '') IS NOT NULL);
ALTER TABLE "DailyReport" ADD CONSTRAINT daily_report_rejected_comment
  CHECK ("status" <> 'REJECTED' OR NULLIF(btrim("reviewComment"), '') IS NOT NULL);
ALTER TABLE "DailyReport" ADD CONSTRAINT daily_report_reviewed
  CHECK (("status" IN ('ACCEPTED', 'REJECTED')) = ("reviewedById" IS NOT NULL AND "reviewedAt" IS NOT NULL));
ALTER TABLE "DailyReport" ADD CONSTRAINT daily_report_reviewer_not_author
  CHECK ("reviewedById" IS NULL OR "reviewedById" <> "authorId");
ALTER TABLE "DailyReport" ADD CONSTRAINT daily_report_submitted
  CHECK (("status" NOT IN ('SUBMITTED', 'INCOMPLETE') OR "submittedAt" IS NOT NULL)
         AND ("status" <> 'MISSING' OR "submittedAt" IS NULL));
ALTER TABLE "DailyReport" ADD CONSTRAINT daily_report_workers CHECK ("workersCount" IS NULL OR "workersCount" >= 0);

CREATE OR REPLACE FUNCTION guard_daily_report() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: daily report % cannot be deleted', OLD."id";
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" NOT IN ('SUBMITTED', 'INCOMPLETE', 'MISSING') THEN
      RAISE EXCEPTION 'immutable: daily report % must be created submitted, incomplete or missing', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."status" IN ('ACCEPTED', 'REJECTED') THEN
    RAISE EXCEPTION 'immutable: daily report % is reviewed', OLD."id";
  END IF;
  IF NOT ((OLD."status" = 'MISSING' AND NEW."status" IN ('MISSING', 'SUBMITTED', 'INCOMPLETE', 'ACCEPTED'))
          OR (OLD."status" IN ('SUBMITTED', 'INCOMPLETE') AND NEW."status" IN ('SUBMITTED', 'INCOMPLETE', 'ACCEPTED', 'REJECTED'))) THEN
    RAISE EXCEPTION 'immutable: daily report % cannot move from % to %', OLD."id", OLD."status", NEW."status";
  END IF;
  IF NEW."projectId" <> OLD."projectId" OR NEW."authorId" <> OLD."authorId" OR NEW."workDate" <> OLD."workDate"
     OR NEW."createdAt" <> OLD."createdAt"
     OR (OLD."sessionId" IS NOT NULL AND NEW."sessionId" IS DISTINCT FROM OLD."sessionId")
     OR (OLD."clientMutationId" IS NOT NULL AND NEW."clientMutationId" IS DISTINCT FROM OLD."clientMutationId") THEN
    RAISE EXCEPTION 'immutable: daily report % : site, author and day are fixed', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER daily_report_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "DailyReport"
  FOR EACH ROW EXECUTE FUNCTION guard_daily_report();
CREATE TRIGGER daily_report_payroll_lock
  BEFORE INSERT OR UPDATE OR DELETE ON "DailyReport"
  FOR EACH ROW EXECUTE FUNCTION guard_attendance_payroll_lock();

-- Contractor work logs are evidence for contractor payments: insert-only.
CREATE OR REPLACE FUNCTION guard_contractor_work_log() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'immutable: contractor work log % is insert-only', OLD."id";
END $$ LANGUAGE plpgsql;
CREATE TRIGGER contractor_work_log_guard
  BEFORE UPDATE OR DELETE ON "ContractorWorkLog"
  FOR EACH ROW EXECUTE FUNCTION guard_contractor_work_log();
ALTER TABLE "ContractorWorkLog" ADD CONSTRAINT contractor_work_log_qty
  CHECK (("qtyDone" IS NULL OR "qtyDone" >= 0) AND ("workers" IS NULL OR "workers" >= 0));

-- Media: what a client may ever see, retention, and links that stay inside one project.
ALTER TABLE "MediaAsset" ADD CONSTRAINT media_client_approved
  CHECK ("visibility" <> 'CLIENT_APPROVED'
         OR ("kind" = 'PHOTO' AND "projectId" IS NOT NULL AND "approvedById" IS NOT NULL AND "approvedAt" IS NOT NULL
             AND "publicationId" IS NOT NULL AND "purgedAt" IS NULL));
ALTER TABLE "MediaAsset" ADD CONSTRAINT media_purge_selfie CHECK ("purgedAt" IS NULL OR "kind" = 'SELFIE');

CREATE OR REPLACE FUNCTION guard_media_asset() RETURNS trigger AS $$
DECLARE
  pid text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: media % cannot be deleted (hide it)', OLD."id";
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."kind" <> OLD."kind" OR NEW."storageKey" <> OLD."storageKey" OR NEW."uploadedById" <> OLD."uploadedById"
       OR NEW."mime" <> OLD."mime" OR NEW."sizeBytes" <> OLD."sizeBytes" OR NEW."createdAt" <> OLD."createdAt"
       OR NEW."pHash" IS DISTINCT FROM OLD."pHash" OR NEW."sha256" IS DISTINCT FROM OLD."sha256"
       OR NEW."takenAt" IS DISTINCT FROM OLD."takenAt" OR NEW."lat" IS DISTINCT FROM OLD."lat"
       OR NEW."lng" IS DISTINCT FROM OLD."lng"
       OR (OLD."thumbKey" IS NOT NULL AND NEW."thumbKey" IS DISTINCT FROM OLD."thumbKey")
       OR (OLD."watermarkKey" IS NOT NULL AND NEW."watermarkKey" IS DISTINCT FROM OLD."watermarkKey")
       OR (OLD."projectId" IS NOT NULL AND NEW."projectId" IS DISTINCT FROM OLD."projectId")
       OR (OLD."clientMutationId" IS NOT NULL AND NEW."clientMutationId" IS DISTINCT FROM OLD."clientMutationId")
       OR (OLD."purgedAt" IS NOT NULL AND NEW."purgedAt" IS DISTINCT FROM OLD."purgedAt") THEN
      RAISE EXCEPTION 'immutable: media % : file, capture data and owner are fixed', OLD."id";
    END IF;
    IF (OLD."taskId" IS NOT NULL AND NEW."taskId" IS DISTINCT FROM OLD."taskId")
       OR (OLD."dailyReportId" IS NOT NULL AND NEW."dailyReportId" IS DISTINCT FROM OLD."dailyReportId")
       OR (OLD."stockMovementId" IS NOT NULL AND NEW."stockMovementId" IS DISTINCT FROM OLD."stockMovementId") THEN
      RAISE EXCEPTION 'immutable: media % is already linked', OLD."id";
    END IF;
  END IF;
  IF NEW."taskId" IS NOT NULL THEN
    SELECT t."projectId" INTO pid FROM "Task" t WHERE t."id" = NEW."taskId";
    IF pid IS DISTINCT FROM NEW."projectId" THEN
      RAISE EXCEPTION 'immutable: media % and task % are on different sites', NEW."id", NEW."taskId";
    END IF;
  END IF;
  IF NEW."dailyReportId" IS NOT NULL THEN
    SELECT r."projectId" INTO pid FROM "DailyReport" r WHERE r."id" = NEW."dailyReportId";
    IF pid IS DISTINCT FROM NEW."projectId" THEN
      RAISE EXCEPTION 'immutable: media % and report % are on different sites', NEW."id", NEW."dailyReportId";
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

CREATE TRIGGER media_asset_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "MediaAsset"
  FOR EACH ROW EXECUTE FUNCTION guard_media_asset();

-- Publications are a record of what was shown to the client: only the chat card link is set later.
CREATE OR REPLACE FUNCTION guard_media_publication() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: publication % cannot be deleted', OLD."id";
  END IF;
  IF (to_jsonb(NEW) - 'messageId') <> (to_jsonb(OLD) - 'messageId')
     OR (OLD."messageId" IS NOT NULL AND NEW."messageId" IS DISTINCT FROM OLD."messageId") THEN
    RAISE EXCEPTION 'immutable: publication % is fixed', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER media_publication_guard
  BEFORE UPDATE OR DELETE ON "MediaPublication"
  FOR EACH ROW EXECUTE FUNCTION guard_media_publication();

-- ═════════════════════════════ phase6_guards (20261129191000) ═════════════════════════════
-- Schema review (phase 6): reviewed reports stay frozen against late links and races; evidence links are fixed once
-- set; contractor work logs and report sessions must match their sources; template project is fixed.


CREATE OR REPLACE FUNCTION guard_task() RETURNS trigger AS $$
DECLARE
  rs text;
  r RECORD;
  tp text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: task % cannot be deleted (cancel it)', OLD."id";
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" NOT IN ('TODO', 'IN_PROGRESS', 'DONE', 'BLOCKED') THEN
      RAISE EXCEPTION 'immutable: task % cannot be created %', NEW."id", NEW."status";
    END IF;
  ELSE
    -- the report row is locked FOR SHARE: a concurrent review (FOR UPDATE) waits, or this waits for it
    IF OLD."dailyReportId" IS NOT NULL THEN
      SELECT x."status"::text INTO rs FROM "DailyReport" x WHERE x."id" = OLD."dailyReportId" FOR SHARE;
      IF rs IN ('ACCEPTED', 'REJECTED') THEN
        RAISE EXCEPTION 'immutable: task % belongs to a reviewed report', OLD."id";
      END IF;
    END IF;
    IF OLD."status" = 'CANCELLED' THEN
      RAISE EXCEPTION 'immutable: task % is cancelled', OLD."id";
    END IF;
    IF NEW."id" <> OLD."id" OR NEW."createdAt" <> OLD."createdAt"
       OR NEW."projectId" <> OLD."projectId" OR NEW."createdById" <> OLD."createdById"
       OR NEW."templateId" IS DISTINCT FROM OLD."templateId" OR NEW."addedBySelf" <> OLD."addedBySelf"
       OR (OLD."clientMutationId" IS NOT NULL AND NEW."clientMutationId" IS DISTINCT FROM OLD."clientMutationId") THEN
      RAISE EXCEPTION 'immutable: task % : project, creator and origin are fixed', OLD."id";
    END IF;
    IF OLD."dailyReportId" IS NOT NULL AND NEW."dailyReportId" IS DISTINCT FROM OLD."dailyReportId" THEN
      RAISE EXCEPTION 'immutable: task % already belongs to a report', OLD."id";
    END IF;
  END IF;
  -- a new link (insert or first set) goes to an open report of the same site, person and day
  IF NEW."dailyReportId" IS NOT NULL AND (TG_OP = 'INSERT' OR OLD."dailyReportId" IS NULL) THEN
    SELECT x."status"::text AS status, x."projectId", x."authorId", x."workDate" INTO r
      FROM "DailyReport" x WHERE x."id" = NEW."dailyReportId" FOR SHARE;
    IF NOT FOUND OR r."projectId" <> NEW."projectId" OR r."authorId" <> NEW."assigneeId" OR r."workDate" <> NEW."workDate" THEN
      RAISE EXCEPTION 'immutable: task % : report of another site, person or day', NEW."id";
    END IF;
    IF r.status IN ('ACCEPTED', 'REJECTED') THEN
      RAISE EXCEPTION 'immutable: task % cannot join a reviewed report', NEW."id";
    END IF;
  END IF;
  IF NEW."templateId" IS NOT NULL AND TG_OP = 'INSERT' THEN
    SELECT tt."projectId" INTO tp FROM "TaskTemplate" tt WHERE tt."id" = NEW."templateId";
    IF tp IS DISTINCT FROM NEW."projectId" THEN
      RAISE EXCEPTION 'immutable: task % comes from a template of another site', NEW."id";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Templates: site and author fixed; never deleted (stop them instead).
CREATE OR REPLACE FUNCTION guard_task_template() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: task template % cannot be deleted (stop it)', OLD."id";
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."projectId" <> OLD."projectId" OR NEW."createdById" <> OLD."createdById"
     OR NEW."createdAt" <> OLD."createdAt" THEN
    RAISE EXCEPTION 'immutable: task template % : site and author are fixed', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER task_template_guard
  BEFORE UPDATE OR DELETE ON "TaskTemplate"
  FOR EACH ROW EXECUTE FUNCTION guard_task_template();

-- Daily reports: the session link belongs to the same person, site and day; id fixed.
CREATE OR REPLACE FUNCTION guard_daily_report() RETURNS trigger AS $$
DECLARE
  s RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: daily report % cannot be deleted', OLD."id";
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" NOT IN ('SUBMITTED', 'INCOMPLETE', 'MISSING') THEN
      RAISE EXCEPTION 'immutable: daily report % must be created submitted, incomplete or missing', NEW."id";
    END IF;
  ELSE
    IF OLD."status" IN ('ACCEPTED', 'REJECTED') THEN
      RAISE EXCEPTION 'immutable: daily report % is reviewed', OLD."id";
    END IF;
    IF NOT ((OLD."status" = 'MISSING' AND NEW."status" IN ('MISSING', 'SUBMITTED', 'INCOMPLETE', 'ACCEPTED'))
            OR (OLD."status" IN ('SUBMITTED', 'INCOMPLETE') AND NEW."status" IN ('SUBMITTED', 'INCOMPLETE', 'ACCEPTED', 'REJECTED'))) THEN
      RAISE EXCEPTION 'immutable: daily report % cannot move from % to %', OLD."id", OLD."status", NEW."status";
    END IF;
    IF NEW."id" <> OLD."id" OR NEW."projectId" <> OLD."projectId" OR NEW."authorId" <> OLD."authorId"
       OR NEW."workDate" <> OLD."workDate" OR NEW."createdAt" <> OLD."createdAt"
       OR (OLD."sessionId" IS NOT NULL AND NEW."sessionId" IS DISTINCT FROM OLD."sessionId")
       OR (OLD."clientMutationId" IS NOT NULL AND NEW."clientMutationId" IS DISTINCT FROM OLD."clientMutationId") THEN
      RAISE EXCEPTION 'immutable: daily report % : site, author and day are fixed', OLD."id";
    END IF;
  END IF;
  IF NEW."sessionId" IS NOT NULL AND (TG_OP = 'INSERT' OR OLD."sessionId" IS NULL) THEN
    SELECT a."userId", a."projectId", a."workDate" INTO s FROM "AttendanceSession" a WHERE a."id" = NEW."sessionId";
    IF NOT FOUND OR s."userId" <> NEW."authorId" OR s."projectId" <> NEW."projectId" OR s."workDate" <> NEW."workDate" THEN
      RAISE EXCEPTION 'immutable: daily report % : session of another person, site or day', NEW."id";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Contractor work logs: one row per DONE task of an accepted report, matching the task (insert-only already).
CREATE OR REPLACE FUNCTION guard_contractor_work_log_insert() RETURNS trigger AS $$
DECLARE
  t RECORD;
  v text;
BEGIN
  IF NEW."taskId" IS NOT NULL THEN
    SELECT k."projectId", k."contractorId", k."workDate", k."status"::text AS status, k."estimateLineId",
           r."status"::text AS report_status
      INTO t
      FROM "Task" k LEFT JOIN "DailyReport" r ON r."id" = k."dailyReportId"
      WHERE k."id" = NEW."taskId";
    IF NOT FOUND OR t."projectId" <> NEW."projectId" OR t."contractorId" IS DISTINCT FROM NEW."contractorId"
       OR t."workDate" <> NEW."workDate" OR t.status <> 'DONE' OR t.report_status IS DISTINCT FROM 'ACCEPTED'
       OR t."estimateLineId" IS DISTINCT FROM NEW."estimateLineId" THEN
      RAISE EXCEPTION 'immutable: work log must match a done task of an accepted report (task %)', NEW."taskId";
    END IF;
  END IF;
  IF NEW."estimateLineId" IS NOT NULL THEN
    SELECT p."acceptedVersionId" INTO v FROM "Project" p WHERE p."id" = NEW."projectId";
    IF NOT EXISTS (SELECT 1 FROM "EstimateLine" l WHERE l."id" = NEW."estimateLineId" AND l."versionId" = v) THEN
      RAISE EXCEPTION 'immutable: work log line % is not in the project''s accepted estimate', NEW."estimateLineId";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER contractor_work_log_insert_guard
  BEFORE INSERT ON "ContractorWorkLog"
  FOR EACH ROW EXECUTE FUNCTION guard_contractor_work_log_insert();

-- Media: evidence links fixed once set (phase 5 links included) and inside the asset's project; nothing joins a
-- reviewed report; a publication link changes only by re-publishing.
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
       OR (OLD."siteVisitId" IS NOT NULL AND NEW."siteVisitId" IS DISTINCT FROM OLD."siteVisitId") THEN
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
  IF NEW."publicationId" IS NOT NULL THEN
    SELECT p."projectId" INTO pid FROM "MediaPublication" p WHERE p."id" = NEW."publicationId";
    IF pid IS DISTINCT FROM NEW."projectId" THEN
      RAISE EXCEPTION 'immutable: media % published on another site', NEW."id";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ═════════════════════════════ phase7_finance_portal_chat (20261129200000) ═════════════════════════════
-- Invoices: one live invoice per payment milestone; voiding records who and when (set together, once).
CREATE UNIQUE INDEX invoice_one_live_per_milestone ON "Invoice" ("milestoneId")
  WHERE "milestoneId" IS NOT NULL AND "status" <> 'VOID';
ALTER TABLE "Invoice" ADD CONSTRAINT invoice_void_provenance
  CHECK (("status" = 'VOID') = ("voidedAt" IS NOT NULL) AND ("voidedAt" IS NULL) = ("voidedById" IS NULL));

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
      IF NEW."voidReason" IS DISTINCT FROM OLD."voidReason" OR NEW."voidedAt" IS DISTINCT FROM OLD."voidedAt"
         OR NEW."voidedById" IS DISTINCT FROM OLD."voidedById" THEN
        RAISE EXCEPTION 'immutable: invoice % is VOID; its void details cannot change', OLD."id";
      END IF;
      IF NEW."paidAmount" > OLD."paidAmount" THEN
        RAISE EXCEPTION 'immutable: invoice % is VOID; paidAmount can only decrease (payment voids)', OLD."id";
      END IF;
    ELSIF NEW."status" <> 'VOID' AND (NEW."voidReason" IS DISTINCT FROM OLD."voidReason"
          OR NEW."voidedAt" IS DISTINCT FROM OLD."voidedAt" OR NEW."voidedById" IS DISTINCT FROM OLD."voidedById") THEN
      RAISE EXCEPTION 'immutable: invoice % : void details are written only when voiding', OLD."id";
    END IF;
    IF (to_jsonb(NEW) - 'status' - 'paidAmount' - 'voidReason' - 'voidedAt' - 'voidedById' - 'pdfAssetId')
       <> (to_jsonb(OLD) - 'status' - 'paidAmount' - 'voidReason' - 'voidedAt' - 'voidedById' - 'pdfAssetId') THEN
      RAISE EXCEPTION 'immutable: invoice % is issued; only status, payment and void fields can change', OLD."id";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Payments: voiding sets voidedAt + voidReason + voidedById together, once.
ALTER TABLE "ClientPayment" ADD CONSTRAINT client_payment_void_provenance
  CHECK (("voidedAt" IS NULL) = ("voidedById" IS NULL));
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
     OR (to_jsonb(NEW) - 'voidedAt' - 'voidReason' - 'voidedById') <> (to_jsonb(OLD) - 'voidedAt' - 'voidReason' - 'voidedById') THEN
    RAISE EXCEPTION 'immutable: client payment % : the only allowed change is voiding it (voidedAt + voidReason + voidedById)', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Allocations never exceed the invoice total (live payments only). Fires after payment_allocation_guard
-- (trigger names sort), which already holds the payment and the invoice rows.
CREATE OR REPLACE FUNCTION check_allocation_invoice_cap() RETURNS trigger AS $$
DECLARE
  inv_total numeric;
  allocated numeric;
BEGIN
  SELECT i."total" INTO inv_total FROM "Invoice" i WHERE i."id" = NEW."invoiceId" FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT COALESCE(sum(a."amount"), 0) INTO allocated
  FROM "PaymentAllocation" a JOIN "ClientPayment" p ON p."id" = a."paymentId"
  WHERE a."invoiceId" = NEW."invoiceId" AND p."voidedAt" IS NULL;
  IF allocated + NEW."amount" > inv_total THEN
    RAISE EXCEPTION 'immutable: invoice % : allocations % + % would exceed its total %',
      NEW."invoiceId", allocated, NEW."amount", inv_total;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER payment_allocation_invoice_cap
  BEFORE INSERT ON "PaymentAllocation"
  FOR EACH ROW EXECUTE FUNCTION check_allocation_invoice_cap();

-- Lock suggestions: one OPEN per project/rule/invoice; closing is recorded.
ALTER TABLE "LockSuggestion" ADD CONSTRAINT lock_suggestion_status
  CHECK ("status" IN ('OPEN', 'ACTED', 'DISMISSED', 'RESOLVED') AND (("status" = 'OPEN') = ("closedAt" IS NULL))
         AND ("status" <> 'DISMISSED' OR NULLIF(btrim("dismissReason"), '') IS NOT NULL));
CREATE UNIQUE INDEX lock_suggestion_one_open
  ON "LockSuggestion" ("projectId", "rule", COALESCE("invoiceId", '')) WHERE "status" = 'OPEN';

-- Portal locks: never deleted; who/when/rule fixed; released once (by a payment or by hand with a reason);
-- the hidden override changes only while active. NOTIFY 'portal_lock' so open SSE streams close at once.
ALTER TABLE "PortalLock" ADD CONSTRAINT portal_lock_release
  CHECK (("releasedAt" IS NULL) = ("releasedById" IS NULL AND "releasedByPaymentId" IS NULL)
         AND ("releasedByPaymentId" IS NULL OR "releasedById" IS NULL)
         AND ("releasedById" IS NULL OR NULLIF(btrim("releaseReason"), '') IS NOT NULL)
         AND (("overrideUntil" IS NULL) = ("overrideById" IS NULL) AND ("overrideById" IS NULL) = ("overrideSetAt" IS NULL)));
CREATE OR REPLACE FUNCTION guard_portal_lock() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: portal lock % cannot be deleted; release it', OLD."id";
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."releasedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'immutable: portal lock % is released', OLD."id";
    END IF;
    IF NEW."id" <> OLD."id" OR NEW."projectId" <> OLD."projectId" OR NEW."rule" <> OLD."rule"
       OR NEW."lockedById" <> OLD."lockedById" OR NEW."lockedAt" <> OLD."lockedAt"
       OR NEW."invoiceId" IS DISTINCT FROM OLD."invoiceId" OR NEW."suggestionId" IS DISTINCT FROM OLD."suggestionId"
       OR NEW."message" IS DISTINCT FROM OLD."message" THEN
      RAISE EXCEPTION 'immutable: portal lock % : who, when, why and the invoice are fixed', OLD."id";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER portal_lock_guard
  BEFORE UPDATE OR DELETE ON "PortalLock"
  FOR EACH ROW EXECUTE FUNCTION guard_portal_lock();
CREATE OR REPLACE FUNCTION notify_portal_lock() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify('portal_lock', json_build_object('projectId', NEW."projectId", 'id', NEW."id")::text);
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER portal_lock_notify AFTER INSERT OR UPDATE ON "PortalLock"
  FOR EACH ROW EXECUTE FUNCTION notify_portal_lock();

-- Chat: messages never deleted (a delete is a tombstone); conversation, author, card and time fixed; a
-- tombstone is final. Edits notify too (SSE refreshes the message).
ALTER TABLE "Message" ADD CONSTRAINT message_mentions CHECK ("mentionUserIds" IS NOT NULL);
CREATE OR REPLACE FUNCTION guard_message() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: message % cannot be deleted (it becomes a tombstone)', OLD."id";
  END IF;
  IF OLD."deletedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'immutable: message % was deleted', OLD."id";
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."conversationId" <> OLD."conversationId"
     OR NEW."authorId" IS DISTINCT FROM OLD."authorId" OR NEW."createdAt" <> OLD."createdAt"
     OR NEW."card"::text IS DISTINCT FROM OLD."card"::text OR NEW."replyToId" IS DISTINCT FROM OLD."replyToId"
     OR NEW."clientMutationId" IS DISTINCT FROM OLD."clientMutationId" THEN
    RAISE EXCEPTION 'immutable: message % : conversation, author, card and time are fixed', OLD."id";
  END IF;
  IF OLD."card" IS NOT NULL AND NEW."body" IS DISTINCT FROM OLD."body" THEN
    RAISE EXCEPTION 'immutable: message % is a system card', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER message_guard
  BEFORE UPDATE OR DELETE ON "Message"
  FOR EACH ROW EXECUTE FUNCTION guard_message();
DROP TRIGGER message_notify ON "Message";
CREATE TRIGGER message_notify AFTER INSERT OR UPDATE ON "Message"
  FOR EACH ROW EXECUTE FUNCTION notify_chat_message();

CREATE OR REPLACE FUNCTION forbid_conversation_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'immutable: conversation % cannot be deleted', OLD."id";
END $$ LANGUAGE plpgsql;
CREATE TRIGGER conversation_guard BEFORE DELETE ON "Conversation"
  FOR EACH ROW EXECUTE FUNCTION forbid_conversation_delete();

-- Custody: a spend names its site; settlements are insert-only and add up.
ALTER TABLE "CustodyTransaction" ADD CONSTRAINT custody_spend_project CHECK ("type" <> 'SPEND' OR "projectId" IS NOT NULL);
ALTER TABLE "CustodySettlement" ADD CONSTRAINT custody_settlement_sum
  CHECK ("closingBalance" = "openingBalance" + "advances" - "spends" - "returns"
         AND "advances" >= 0 AND "spends" >= 0 AND "returns" >= 0);
CREATE OR REPLACE FUNCTION forbid_custody_settlement_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'immutable: custody settlement % is final', OLD."id";
END $$ LANGUAGE plpgsql;
CREATE TRIGGER custody_settlement_guard BEFORE UPDATE OR DELETE ON "CustodySettlement"
  FOR EACH ROW EXECUTE FUNCTION forbid_custody_settlement_change();

-- Every project has its two conversations (new projects get them in the same transaction as the project).
INSERT INTO "Conversation" ("id", "projectId", "kind")
SELECT 'cv' || md5(p."id" || k.kind), p."id", k.kind::"ConversationKind"
FROM "Project" p CROSS JOIN (VALUES ('CLIENT'), ('INTERNAL')) AS k(kind)
ON CONFLICT ("projectId", "kind") DO NOTHING;

-- ═════════════════════════════ estimate_line_client_note (20261129201000) ═════════════════════════════
ALTER TABLE "EstimateLine" ADD CONSTRAINT estimate_line_client_note CHECK ("clientNote" IS NULL OR btrim("clientNote") <> '');

-- ───────── phase 7 guards (20261129202000_phase7_guards) ─────────
-- Phase 7 review follow-ups (schema-guardian, ledger-money-reviewer): DB backstops for the lock/suggestion races
-- fixed in the services, a VOID invoice is never paid, and the allocation cap checks its own isolation level.

-- A portal lock is inserted active, without an override, and (when it shows an invoice) on an open invoice of
-- the same project. The service locks the invoice row first; this is the backstop.
CREATE OR REPLACE FUNCTION guard_portal_lock_insert() RETURNS trigger AS $$
DECLARE
  inv_project text;
  inv_status text;
BEGIN
  IF NEW."releasedAt" IS NOT NULL OR NEW."overrideUntil" IS NOT NULL THEN
    RAISE EXCEPTION 'immutable: portal lock % must be inserted active and without an override', NEW."id";
  END IF;
  IF NEW."invoiceId" IS NOT NULL THEN
    SELECT i."projectId", i."status"::text INTO inv_project, inv_status
    FROM "Invoice" i WHERE i."id" = NEW."invoiceId" FOR SHARE;
    IF NOT FOUND OR inv_project IS DISTINCT FROM NEW."projectId" OR inv_status NOT IN ('ISSUED', 'PARTIALLY_PAID') THEN
      RAISE EXCEPTION 'immutable: portal lock % needs an open invoice of its own project', NEW."id";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER portal_lock_insert_guard
  BEFORE INSERT ON "PortalLock"
  FOR EACH ROW EXECUTE FUNCTION guard_portal_lock_insert();

-- A closed suggestion (ACTED / DISMISSED / RESOLVED) is final, so a dismissal's snooze can never be overwritten;
-- project, rule, invoice and creation time are fixed; never deleted.
CREATE OR REPLACE FUNCTION guard_lock_suggestion() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: lock suggestion % cannot be deleted', OLD."id";
  END IF;
  IF OLD."status" <> 'OPEN' THEN
    RAISE EXCEPTION 'immutable: lock suggestion % is closed (%)', OLD."id", OLD."status";
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."projectId" <> OLD."projectId" OR NEW."rule" <> OLD."rule"
     OR NEW."invoiceId" IS DISTINCT FROM OLD."invoiceId" OR NEW."createdAt" <> OLD."createdAt" THEN
    RAISE EXCEPTION 'immutable: lock suggestion % : project, rule, invoice and time are fixed', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER lock_suggestion_guard
  BEFORE UPDATE OR DELETE ON "LockSuggestion"
  FOR EACH ROW EXECUTE FUNCTION guard_lock_suggestion();

-- A void invoice carries no payment (voidInvoice refuses live payments; a payment void lowers paidAmount).
ALTER TABLE "Invoice" ADD CONSTRAINT invoice_void_unpaid CHECK ("status" <> 'VOID' OR "paidAmount" = 0);

-- The allocation cap no longer relies on payment_allocation_guard firing first for its isolation check.
CREATE OR REPLACE FUNCTION check_allocation_invoice_cap() RETURNS trigger AS $$
DECLARE
  inv_total numeric;
  allocated numeric;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'immutable: payment allocations must be written in a READ COMMITTED transaction (this one is %)',
      current_setting('transaction_isolation');
  END IF;
  SELECT i."total" INTO inv_total FROM "Invoice" i WHERE i."id" = NEW."invoiceId" FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT COALESCE(sum(a."amount"), 0) INTO allocated
  FROM "PaymentAllocation" a JOIN "ClientPayment" p ON p."id" = a."paymentId"
  WHERE a."invoiceId" = NEW."invoiceId" AND p."voidedAt" IS NULL;
  IF allocated + NEW."amount" > inv_total THEN
    RAISE EXCEPTION 'immutable: invoice % : allocations % + % would exceed its total %',
      NEW."invoiceId", allocated, NEW."amount", inv_total;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ───────── phase 8 payroll (20261129210000_phase8_payroll) ─────────
-- ═════════════════════════════ phase8_payroll (raw SQL) ═════════════════════════════
-- docs/modules/08-payroll.md; defaults docs/plans/phase-8.md.

-- One definition of "frozen by payroll": from the owner's approval on, a period's evidence is final.
CREATE OR REPLACE FUNCTION payroll_run_frozen(st text) RETURNS boolean AS $$
  SELECT st IN ('OWNER_APPROVED', 'DISPUTE_WINDOW', 'LOCKED', 'PAID')
$$ LANGUAGE sql IMMUTABLE;

-- Attendance days, exceptions, daily reports and overtime requests (all keyed by "workDate").
CREATE OR REPLACE FUNCTION guard_attendance_payroll_lock() RETURNS trigger AS $$
DECLARE
  d date;
  r RECORD;
BEGIN
  FOREACH d IN ARRAY (CASE TG_OP
                        WHEN 'INSERT' THEN ARRAY[NEW."workDate"]::date[]
                        WHEN 'DELETE' THEN ARRAY[OLD."workDate"]::date[]
                        ELSE ARRAY[OLD."workDate", NEW."workDate"]::date[] END) LOOP
    FOR r IN SELECT p."id", p."status"::text AS status FROM "PayrollRun" p
             WHERE d BETWEEN p."periodFrom" AND p."periodTo" FOR SHARE LOOP
      IF payroll_run_frozen(r.status) THEN
        RAISE EXCEPTION 'immutable: % on % belongs to payroll run % (%), approved or locked', TG_TABLE_NAME, d, r."id", r.status;
      END IF;
    END LOOP;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION guard_leave_payroll_lock() RETURNS trigger AS $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT p."id", p."status"::text AS status FROM "PayrollRun" p
           WHERE (TG_OP <> 'INSERT' AND daterange(OLD."from", OLD."to", '[]') && daterange(p."periodFrom", p."periodTo", '[]'))
              OR (TG_OP <> 'DELETE' AND daterange(NEW."from", NEW."to", '[]') && daterange(p."periodFrom", p."periodTo", '[]'))
           FOR SHARE LOOP
    IF payroll_run_frozen(r.status) THEN
      RAISE EXCEPTION 'immutable: leave record overlaps payroll run % (%), approved or locked', r."id", r.status;
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Overtime requests: positive minutes, decided once with provenance, one live request per employee and day,
-- frozen with the payroll period.
ALTER TABLE "OvertimeRequest" ADD CONSTRAINT overtime_request_values
  CHECK ("minutes" > 0 AND "minutes" <= 1440 AND btrim("reason") <> ''
         AND (("status" = 'PENDING') = ("decidedAt" IS NULL))
         AND ("decidedAt" IS NULL OR "decidedById" IS NOT NULL));
CREATE UNIQUE INDEX overtime_request_one_live_per_day
  ON "OvertimeRequest" ("employeeId", "workDate") WHERE "status" IN ('PENDING', 'APPROVED');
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
  IF OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'immutable: overtime request % was decided (%)', OLD."id", OLD."status";
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'decidedById' - 'decidedAt' - 'decisionNote')
     <> (to_jsonb(OLD) - 'status' - 'decidedById' - 'decidedAt' - 'decisionNote') THEN
    RAISE EXCEPTION 'immutable: overtime request % : only the decision can change', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER overtime_request_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "OvertimeRequest"
  FOR EACH ROW EXECUTE FUNCTION guard_overtime_request();
CREATE TRIGGER overtime_request_payroll_lock
  BEFORE INSERT OR UPDATE OR DELETE ON "OvertimeRequest"
  FOR EACH ROW EXECUTE FUNCTION guard_attendance_payroll_lock();

-- Salary history: positive base, insert-only, never effective inside an approved/locked payroll period.
ALTER TABLE "SalaryHistory" ADD CONSTRAINT salary_history_amounts CHECK ("baseSalary" > 0 AND "allowances" >= 0);
CREATE OR REPLACE FUNCTION guard_salary_history() RETURNS trigger AS $$
DECLARE
  r RECORD;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'immutable: salary row % is history; add a new row instead', OLD."id";
  END IF;
  FOR r IN SELECT p."id", p."status"::text AS status FROM "PayrollRun" p
           WHERE p."periodTo" >= NEW."effectiveFrom" FOR SHARE LOOP
    IF payroll_run_frozen(r.status) THEN
      RAISE EXCEPTION 'immutable: a salary effective % falls inside payroll run % (%), approved or locked',
        NEW."effectiveFrom", r."id", r.status;
    END IF;
  END LOOP;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER salary_history_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "SalaryHistory"
  FOR EACH ROW EXECUTE FUNCTION guard_salary_history();

ALTER TABLE "PolicyVersion" ADD CONSTRAINT policy_version_days_per_month CHECK ("daysPerMonth" BETWEEN 1 AND 31);

-- Payroll run lifecycle: review provenance set with its status (cleared when sent back), paid provenance.
ALTER TABLE "PayrollRun" ADD CONSTRAINT payroll_run_review_provenance CHECK (
  (("status" IN ('ACCOUNTANT_REVIEWED', 'MANAGER_REVIEWED', 'OWNER_APPROVED', 'DISPUTE_WINDOW', 'LOCKED', 'PAID'))
     = ("accountantReviewedAt" IS NOT NULL))
  AND (("accountantReviewedAt" IS NULL) = ("accountantReviewedById" IS NULL))
  AND (("status" IN ('MANAGER_REVIEWED', 'OWNER_APPROVED', 'DISPUTE_WINDOW', 'LOCKED', 'PAID')) = ("managerReviewedAt" IS NOT NULL))
  AND (("managerReviewedAt" IS NULL) = ("managerReviewedById" IS NULL))
  AND (("status" IN ('OWNER_APPROVED', 'DISPUTE_WINDOW', 'LOCKED', 'PAID')) = ("ownerApprovedAt" IS NOT NULL))
  AND (("ownerApprovedAt" IS NULL) = ("ownerApprovedById" IS NULL))
  AND ("status" NOT IN ('DISPUTE_WINDOW', 'LOCKED', 'PAID') OR "disputeWindowEndsAt" IS NOT NULL)
  AND (("status" = 'PAID') = ("paidAt" IS NOT NULL))
  AND (("paidAt" IS NULL) = ("paidById" IS NULL))
  AND ("status" = 'DRAFT' OR ("computedAt" IS NOT NULL AND "inputsHash" IS NOT NULL))
  AND "computeRevision" >= 0 AND ("windowHours" IS NULL OR "windowHours" BETWEEN 1 AND 720));

-- Transitions: DRAFT → COMPUTED → ACCOUNTANT_REVIEWED → MANAGER_REVIEWED → (OWNER_APPROVED →) DISPUTE_WINDOW → LOCKED
-- → PAID; recompute COMPUTED → COMPUTED; both reviews can go back to COMPUTED (sent back). From the owner's approval
-- on, only the window/lock fields and the totals (a dispute adjusting one line) change; LOCKED/PAID frozen as before.
CREATE OR REPLACE FUNCTION forbid_locked_payroll_run_change() RETURNS trigger AS $$
BEGIN
  IF OLD."status" IN ('LOCKED', 'PAID') THEN
    IF TG_OP = 'UPDATE'
       AND OLD."status" = 'LOCKED' AND NEW."status" IN ('LOCKED', 'PAID')
       AND (to_jsonb(NEW) - 'status' - 'payoutDate' - 'paidAt' - 'paidById')
         = (to_jsonb(OLD) - 'status' - 'payoutDate' - 'paidAt' - 'paidById') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'immutable: payroll run % is %; it cannot be changed or deleted', OLD."id", OLD."status";
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF payroll_run_frozen(OLD."status"::text) THEN
      RAISE EXCEPTION 'immutable: payroll run % is %; it cannot be deleted', OLD."id", OLD."status";
    END IF;
    RETURN OLD;
  END IF;
  IF NEW."status" <> OLD."status" AND (OLD."status"::text, NEW."status"::text) NOT IN (
       ('DRAFT', 'COMPUTED'),
       ('COMPUTED', 'ACCOUNTANT_REVIEWED'),
       ('ACCOUNTANT_REVIEWED', 'MANAGER_REVIEWED'), ('ACCOUNTANT_REVIEWED', 'COMPUTED'),
       ('MANAGER_REVIEWED', 'OWNER_APPROVED'), ('MANAGER_REVIEWED', 'DISPUTE_WINDOW'), ('MANAGER_REVIEWED', 'COMPUTED'),
       ('OWNER_APPROVED', 'DISPUTE_WINDOW'),
       ('DISPUTE_WINDOW', 'LOCKED')) THEN
    RAISE EXCEPTION 'immutable: payroll run % cannot go from % to %', OLD."id", OLD."status", NEW."status";
  END IF;
  IF payroll_run_frozen(OLD."status"::text)
     AND (to_jsonb(NEW) - 'status' - 'disputeWindowEndsAt' - 'lockedAt' - 'totalNet' - 'totalEarnings' - 'totalDeductions')
       <> (to_jsonb(OLD) - 'status' - 'disputeWindowEndsAt' - 'lockedAt' - 'totalNet' - 'totalEarnings' - 'totalDeductions') THEN
    RAISE EXCEPTION 'immutable: payroll run % is %; its inputs and approvals are fixed', OLD."id", OLD."status";
  END IF;
  IF NEW."status" = 'LOCKED' AND EXISTS (SELECT 1 FROM "Payslip" p WHERE p."runId" = NEW."id" AND p."net" < 0) THEN
    RAISE EXCEPTION 'immutable: payroll run % has a payslip with a negative net; it cannot lock', NEW."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Payslips and lines.
ALTER TABLE "Payslip" ADD CONSTRAINT payslip_totals
  CHECK ("net" = "earnings" - "deductions" AND "earnings" >= 0 AND "deductions" >= 0 AND "anomalies" IS NOT NULL);
ALTER TABLE "PayslipLine" ADD CONSTRAINT payslip_line_values
  CHECK ("qty" >= 0 AND "amount" >= 0 AND btrim("lineKey") <> '' AND btrim("label") <> ''
         AND "ruleKind" IS NOT NULL
         AND "ruleKind" IN ('BASE', 'ALLOWANCE', 'LATE_TIER', 'EARLY_LEAVE', 'ABSENCE', 'UNPAID_LEAVE', 'MISSING_REPORT',
                            'MISSED_PING', 'OVERTIME', 'FIXED_INCENTIVE', 'MANUAL', 'CUSTODY', 'ADJUSTMENT')
         AND ("ruleKind" NOT IN ('MANUAL', 'CUSTODY') OR ("isManual" AND NULLIF(btrim("note"), '') IS NOT NULL)));

-- Reviewer comments: insert-only except the resolution, set once.
ALTER TABLE "PayrollComment" ADD CONSTRAINT payroll_comment_values
  CHECK (btrim("text") <> '' AND (("resolvedAt" IS NULL) = ("resolvedById" IS NULL)));
CREATE OR REPLACE FUNCTION guard_payroll_comment() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: payroll comment % cannot be deleted', OLD."id";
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
CREATE TRIGGER payroll_comment_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "PayrollComment"
  FOR EACH ROW EXECUTE FUNCTION guard_payroll_comment();

-- Disputes: opened only during the run's window, on a line of the same payslip; one PENDING per line; resolved
-- once with an outcome and a reply (ADJUSTED/CARRIED → APPROVED, REJECTED → REJECTED); never deleted.
ALTER TABLE "PayrollDispute" ADD CONSTRAINT payroll_dispute_values
  CHECK (btrim("reason") <> ''
         AND (("status" = 'PENDING') = ("resolvedAt" IS NULL))
         AND (("resolvedAt" IS NULL) = ("outcome" IS NULL))
         AND ("outcome" IS NULL OR ("outcome" IN ('ADJUSTED', 'REJECTED', 'CARRIED')
                                    AND "resolvedById" IS NOT NULL AND NULLIF(btrim("resolution"), '') IS NOT NULL
                                    AND ("status" = 'REJECTED') = ("outcome" = 'REJECTED')
                                    AND "status" IN ('APPROVED', 'REJECTED'))));
CREATE UNIQUE INDEX payroll_dispute_one_pending_per_line
  ON "PayrollDispute" ("payslipLineId") WHERE "status" = 'PENDING';
CREATE OR REPLACE FUNCTION guard_payroll_dispute() RETURNS trigger AS $$
DECLARE
  st text;
  ends timestamptz;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: payroll dispute % cannot be deleted', OLD."id";
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT r."status"::text, r."disputeWindowEndsAt" INTO st, ends
    FROM "Payslip" p JOIN "PayrollRun" r ON r."id" = p."runId" WHERE p."id" = NEW."payslipId"
    FOR SHARE OF r;
    IF st IS DISTINCT FROM 'DISPUTE_WINDOW' OR ends IS NULL OR now() > ends THEN
      RAISE EXCEPTION 'immutable: payslip % : disputes are opened only during the dispute window', NEW."payslipId";
    END IF;
    IF NEW."status" <> 'PENDING' THEN
      RAISE EXCEPTION 'immutable: payroll dispute % must be created PENDING', NEW."id";
    END IF;
    IF NEW."payslipLineId" IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM "PayslipLine" l WHERE l."id" = NEW."payslipLineId" AND l."payslipId" = NEW."payslipId") THEN
      RAISE EXCEPTION 'immutable: payroll dispute % : the line belongs to another payslip', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'immutable: payroll dispute % was resolved', OLD."id";
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'resolution' - 'resolvedById' - 'resolvedAt' - 'outcome')
     <> (to_jsonb(OLD) - 'status' - 'resolution' - 'resolvedById' - 'resolvedAt' - 'outcome') THEN
    RAISE EXCEPTION 'immutable: payroll dispute % : only its resolution can change', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER payroll_dispute_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "PayrollDispute"
  FOR EACH ROW EXECUTE FUNCTION guard_payroll_dispute();

-- Adjustments carried to a later run: non-zero, consumed once, never deleted.
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT payroll_adjustment_values
  CHECK ("amount" <> 0 AND btrim("reason") <> '' AND ("consumedRunId" IS NULL OR "consumedRunId" <> "sourceRunId"));
CREATE OR REPLACE FUNCTION guard_payroll_adjustment() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: payroll adjustment % cannot be deleted', OLD."id";
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."consumedRunId" IS NOT NULL THEN
      RAISE EXCEPTION 'immutable: payroll adjustment % must be created unconsumed', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."consumedRunId" IS NOT NULL
     OR (to_jsonb(NEW) - 'consumedRunId') <> (to_jsonb(OLD) - 'consumedRunId') THEN
    RAISE EXCEPTION 'immutable: payroll adjustment % : only its consuming run can be set, once', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER payroll_adjustment_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "PayrollAdjustment"
  FOR EACH ROW EXECUTE FUNCTION guard_payroll_adjustment();

-- A custody transaction linked to a payroll line is the RETURN posted when the run locks.
ALTER TABLE "CustodyTransaction" ADD CONSTRAINT custody_payroll_return
  CHECK ("payslipLineId" IS NULL OR ("type" = 'RETURN' AND "status" = 'APPROVED'));
CREATE INDEX "OvertimeRequest_status_employeeId_idx" ON "OvertimeRequest" ("status", "employeeId");

-- ───────── phase 8 guards (20261129211000_phase8_guards) ─────────
-- Phase 8 follow-up: a salary row is refused only when it would change a payslip the employee already has in an
-- approved/locked run (a new hire's history can still be entered from their hire date).
CREATE OR REPLACE FUNCTION guard_salary_history() RETURNS trigger AS $$
DECLARE
  r RECORD;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'immutable: salary row % is history; add a new row instead', OLD."id";
  END IF;
  FOR r IN SELECT p."id", p."status"::text AS status
           FROM "PayrollRun" p JOIN "Payslip" s ON s."runId" = p."id" AND s."employeeId" = NEW."employeeId"
           WHERE p."periodTo" >= NEW."effectiveFrom"
           FOR SHARE OF p LOOP
    IF payroll_run_frozen(r.status) THEN
      RAISE EXCEPTION 'immutable: a salary effective % changes payroll run % (%), approved or locked',
        NEW."effectiveFrom", r."id", r.status;
    END IF;
  END LOOP;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ───────── phase 8 hardening (20261129212000_phase8_hardening) ─────────
-- Phase 8 review follow-ups (schema-guardian, ledger-money-reviewer, authz-auditor): the DB enforces "frozen from
-- the owner's approval" for payslips and lines too; the window and lock times move only on their own transitions;
-- compute fields change only with a recompute; ADJUSTED only during the window; adjustments consumed by a later run.

-- Payslips: frozen from approval except the totals a dispute adjustment moves (and the PDF cache pointer); no
-- inserts or deletes; LOCKED/PAID: only the PDF cache pointer.
CREATE OR REPLACE FUNCTION forbid_locked_payslip_change() RETURNS trigger AS $$
DECLARE
  old_run_status text;
  new_run_status text;
  st text;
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
  st := COALESCE(old_run_status, new_run_status);
  IF payroll_run_frozen(st) OR payroll_run_frozen(COALESCE(new_run_status, st)) THEN
    IF TG_OP = 'UPDATE'
       AND (to_jsonb(NEW) - 'earnings' - 'deductions' - 'net' - 'adjustedAfterApproval' - 'pdfAssetId')
         = (to_jsonb(OLD) - 'earnings' - 'deductions' - 'net' - 'adjustedAfterApproval' - 'pdfAssetId') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'immutable: payroll run is approved; payslip can change only by a dispute adjustment';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Lines: frozen from approval except the amount of a disputed line (qty/rate/amount/note); LOCKED/PAID: nothing.
CREATE OR REPLACE FUNCTION forbid_locked_payroll_change() RETURNS trigger AS $$
DECLARE
  old_status text;
  new_status text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT r."status" INTO old_status
    FROM "Payslip" p JOIN "PayrollRun" r ON r."id" = p."runId"
    WHERE p."id" = OLD."payslipId"
    FOR NO KEY UPDATE OF r;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    SELECT r."status" INTO new_status
    FROM "Payslip" p JOIN "PayrollRun" r ON r."id" = p."runId"
    WHERE p."id" = NEW."payslipId"
    FOR NO KEY UPDATE OF r;
  END IF;
  IF old_status IN ('LOCKED', 'PAID') OR new_status IN ('LOCKED', 'PAID') THEN
    RAISE EXCEPTION 'immutable: payroll run is locked; payslip line cannot be changed';
  END IF;
  IF payroll_run_frozen(COALESCE(old_status, '')) OR payroll_run_frozen(COALESCE(new_status, '')) THEN
    IF TG_OP = 'UPDATE'
       AND (to_jsonb(NEW) - 'qty' - 'rate' - 'amount' - 'note') = (to_jsonb(OLD) - 'qty' - 'rate' - 'amount' - 'note') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'immutable: payroll run is approved; a line changes only by a dispute adjustment';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Runs: the window end is set only on entering DISPUTE_WINDOW; the lock time only on → LOCKED; totals change in the
-- window only; inputs hash / compute time / policy / revision change only with a recompute (to COMPUTED, revision up).
ALTER TABLE "PayrollRun" ADD CONSTRAINT payroll_run_locked_at CHECK (("lockedAt" IS NULL) = ("status" NOT IN ('LOCKED', 'PAID')));
CREATE OR REPLACE FUNCTION forbid_locked_payroll_run_change() RETURNS trigger AS $$
BEGIN
  IF OLD."status" IN ('LOCKED', 'PAID') THEN
    IF TG_OP = 'UPDATE'
       AND OLD."status" = 'LOCKED' AND NEW."status" IN ('LOCKED', 'PAID')
       AND (to_jsonb(NEW) - 'status' - 'payoutDate' - 'paidAt' - 'paidById')
         = (to_jsonb(OLD) - 'status' - 'payoutDate' - 'paidAt' - 'paidById') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'immutable: payroll run % is %; it cannot be changed or deleted', OLD."id", OLD."status";
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF payroll_run_frozen(OLD."status"::text) THEN
      RAISE EXCEPTION 'immutable: payroll run % is %; it cannot be deleted', OLD."id", OLD."status";
    END IF;
    RETURN OLD;
  END IF;
  IF NEW."status" <> OLD."status" AND (OLD."status"::text, NEW."status"::text) NOT IN (
       ('DRAFT', 'COMPUTED'),
       ('COMPUTED', 'ACCOUNTANT_REVIEWED'),
       ('ACCOUNTANT_REVIEWED', 'MANAGER_REVIEWED'), ('ACCOUNTANT_REVIEWED', 'COMPUTED'),
       ('MANAGER_REVIEWED', 'OWNER_APPROVED'), ('MANAGER_REVIEWED', 'DISPUTE_WINDOW'), ('MANAGER_REVIEWED', 'COMPUTED'),
       ('OWNER_APPROVED', 'DISPUTE_WINDOW'),
       ('DISPUTE_WINDOW', 'LOCKED')) THEN
    RAISE EXCEPTION 'immutable: payroll run % cannot go from % to %', OLD."id", OLD."status", NEW."status";
  END IF;
  IF NEW."disputeWindowEndsAt" IS DISTINCT FROM OLD."disputeWindowEndsAt"
     AND NOT (NEW."status" = 'DISPUTE_WINDOW' AND OLD."status" <> 'DISPUTE_WINDOW') THEN
    RAISE EXCEPTION 'immutable: payroll run % : the dispute window is set once, on approval', OLD."id";
  END IF;
  IF NEW."lockedAt" IS DISTINCT FROM OLD."lockedAt" AND NOT (NEW."status" = 'LOCKED' AND OLD."status" = 'DISPUTE_WINDOW') THEN
    RAISE EXCEPTION 'immutable: payroll run % : the lock time is set only when it locks', OLD."id";
  END IF;
  IF (NEW."inputsHash" IS DISTINCT FROM OLD."inputsHash" OR NEW."computedAt" IS DISTINCT FROM OLD."computedAt"
      OR NEW."policyVersionId" <> OLD."policyVersionId" OR NEW."computeRevision" <> OLD."computeRevision")
     AND NOT (NEW."status" = 'COMPUTED' AND NEW."computeRevision" > OLD."computeRevision") THEN
    RAISE EXCEPTION 'immutable: payroll run % : inputs change only with a recompute', OLD."id";
  END IF;
  IF payroll_run_frozen(OLD."status"::text) THEN
    IF (to_jsonb(NEW) - 'status' - 'disputeWindowEndsAt' - 'lockedAt' - 'totalNet' - 'totalEarnings' - 'totalDeductions')
       <> (to_jsonb(OLD) - 'status' - 'disputeWindowEndsAt' - 'lockedAt' - 'totalNet' - 'totalEarnings' - 'totalDeductions') THEN
      RAISE EXCEPTION 'immutable: payroll run % is %; its inputs and approvals are fixed', OLD."id", OLD."status";
    END IF;
    IF OLD."status" <> 'DISPUTE_WINDOW'
       AND (NEW."totalNet" <> OLD."totalNet" OR NEW."totalEarnings" <> OLD."totalEarnings"
            OR NEW."totalDeductions" <> OLD."totalDeductions") THEN
      RAISE EXCEPTION 'immutable: payroll run % : totals change only by a dispute adjustment in the window', OLD."id";
    END IF;
  END IF;
  IF NEW."status" = 'LOCKED' AND EXISTS (SELECT 1 FROM "Payslip" p WHERE p."runId" = NEW."id" AND p."net" < 0) THEN
    RAISE EXCEPTION 'immutable: payroll run % has a payslip with a negative net; it cannot lock', NEW."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Disputes: opened while now() is before the window end (same rule as the service); ADJUSTED only in the window.
CREATE OR REPLACE FUNCTION guard_payroll_dispute() RETURNS trigger AS $$
DECLARE
  st text;
  ends timestamptz;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: payroll dispute % cannot be deleted', OLD."id";
  END IF;
  SELECT r."status"::text, r."disputeWindowEndsAt" INTO st, ends
  FROM "Payslip" p JOIN "PayrollRun" r ON r."id" = p."runId" WHERE p."id" = NEW."payslipId"
  FOR SHARE OF r;
  IF TG_OP = 'INSERT' THEN
    IF st IS DISTINCT FROM 'DISPUTE_WINDOW' OR ends IS NULL OR now() >= ends THEN
      RAISE EXCEPTION 'immutable: payslip % : disputes are opened only during the dispute window', NEW."payslipId";
    END IF;
    IF NEW."status" <> 'PENDING' THEN
      RAISE EXCEPTION 'immutable: payroll dispute % must be created PENDING', NEW."id";
    END IF;
    IF NEW."payslipLineId" IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM "PayslipLine" l WHERE l."id" = NEW."payslipLineId" AND l."payslipId" = NEW."payslipId") THEN
      RAISE EXCEPTION 'immutable: payroll dispute % : the line belongs to another payslip', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'immutable: payroll dispute % was resolved', OLD."id";
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'resolution' - 'resolvedById' - 'resolvedAt' - 'outcome')
     <> (to_jsonb(OLD) - 'status' - 'resolution' - 'resolvedById' - 'resolvedAt' - 'outcome') THEN
    RAISE EXCEPTION 'immutable: payroll dispute % : only its resolution can change', OLD."id";
  END IF;
  IF NEW."outcome" = 'ADJUSTED' AND st IS DISTINCT FROM 'DISPUTE_WINDOW' THEN
    RAISE EXCEPTION 'immutable: payroll dispute % : a line is adjusted only during the window', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Adjustments: consumed by a run of a later month than the one they came from.
CREATE OR REPLACE FUNCTION guard_payroll_adjustment() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: payroll adjustment % cannot be deleted', OLD."id";
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."consumedRunId" IS NOT NULL THEN
      RAISE EXCEPTION 'immutable: payroll adjustment % must be created unconsumed', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."consumedRunId" IS NOT NULL
     OR (to_jsonb(NEW) - 'consumedRunId') <> (to_jsonb(OLD) - 'consumedRunId') THEN
    RAISE EXCEPTION 'immutable: payroll adjustment % : only its consuming run can be set, once', OLD."id";
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "PayrollRun" c, "PayrollRun" s
                 WHERE c."id" = NEW."consumedRunId" AND s."id" = NEW."sourceRunId" AND c."periodFrom" > s."periodTo") THEN
    RAISE EXCEPTION 'immutable: payroll adjustment % : consumed only by a later month', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ───────── phase 9 hardening (20261129220000_phase9_hardening) ─────────
-- ═════════════════════════════ phase9_hardening (raw SQL) ═════════════════════════════
-- The audit trail is append-only (closes a phase 0 gap: it was service-enforced only).
CREATE OR REPLACE FUNCTION forbid_audit_log_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'immutable: audit log % is append-only', OLD."id";
END $$ LANGUAGE plpgsql;
CREATE TRIGGER audit_log_append_only
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION forbid_audit_log_change();

-- A holiday inside a payroll month that the owner approved (or later) cannot appear, move or disappear: it would
-- change approved pay.
CREATE OR REPLACE FUNCTION guard_holiday_payroll_lock() RETURNS trigger AS $$
DECLARE
  d date;
  r RECORD;
BEGIN
  FOREACH d IN ARRAY (CASE TG_OP
                        WHEN 'INSERT' THEN ARRAY[NEW."date"]::date[]
                        WHEN 'DELETE' THEN ARRAY[OLD."date"]::date[]
                        ELSE ARRAY[OLD."date", NEW."date"]::date[] END) LOOP
    FOR r IN SELECT p."id", p."status"::text AS status FROM "PayrollRun" p
             WHERE d BETWEEN p."periodFrom" AND p."periodTo" FOR SHARE LOOP
      IF payroll_run_frozen(r.status) THEN
        RAISE EXCEPTION 'immutable: holiday on % belongs to payroll run % (%), approved or locked', d, r."id", r.status;
      END IF;
    END LOOP;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER holiday_payroll_lock
  BEFORE INSERT OR UPDATE OR DELETE ON "Holiday"
  FOR EACH ROW EXECUTE FUNCTION guard_holiday_payroll_lock();

ALTER TABLE "BackupRun" ADD CONSTRAINT backup_run_kind CHECK ("kind" IN ('NIGHTLY', 'VERIFY'));

-- 20261129230000_phase9_review — Phase 9 review fixes (schema-guardian): partial indexes for the push and prune jobs, a consistency CHECK on the
-- backup log. Small tables in production at this point; plain CREATE INDEX is fine.

-- notifications.push every minute: unsent rows of the last 6 hours
CREATE INDEX notification_unpushed ON "Notification" ("createdAt") WHERE "pushedAt" IS NULL;
-- notifications.prune daily: read rows older than 180 days
CREATE INDEX notification_read_at ON "Notification" ("readAt") WHERE "readAt" IS NOT NULL;

-- a run is finished exactly when its outcome is known; it never ends before it starts; sizes are not negative
ALTER TABLE "BackupRun" ADD CONSTRAINT backup_run_finished CHECK (
  ("ok" IS NULL) = ("finishedAt" IS NULL)
  AND ("finishedAt" IS NULL OR "finishedAt" >= "startedAt")
  AND ("bytes" IS NULL OR "bytes" >= 0)
);

-- ───────── completion (20261223101000_completion) ─────────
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

-- ── A supplier's credit note is recorded next to the bill (owner, 2026-12-27) ──
-- The bill charges for the whole delivery; the note credits what the supplier took back. Same document, same rules.
DROP INDEX purchase_invoice_one_live_number;
CREATE UNIQUE INDEX purchase_invoice_one_live_number ON "PurchaseInvoice" ("supplierId", "credit", lower(btrim("number")))
  WHERE "number" IS NOT NULL AND "voidedAt" IS NULL;
ALTER TABLE "PurchaseInvoiceLine" DROP CONSTRAINT purchase_invoice_line_money;
ALTER TABLE "PurchaseInvoiceLine" ADD CONSTRAINT purchase_invoice_line_money
  CHECK ("amount" >= 0 AND "costBefore" >= 0 AND "returnedQty" >= 0 AND "returnedCost" >= 0
         AND ("returnedQty" > 0 OR "returnedCost" = 0)
         AND (NOT "credit" OR "returnedQty" = 0)
         AND "adjustment" = CASE WHEN "credit" THEN "costBefore" - "amount"
                                 ELSE "amount" - "costBefore" + "returnedCost" END);
CREATE OR REPLACE FUNCTION guard_purchase_invoice_line() RETURNS trigger AS $$
DECLARE
  inv RECORD;
  mv  RECORD;
  used numeric;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: supplier bill line % cannot be deleted; void the bill', OLD."id";
  END IF;
  SELECT i."credit", i."supplierId", i."total", i."voidedAt", i."recordedXid" INTO inv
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
  IF NEW."credit" <> inv."credit" THEN
    RAISE EXCEPTION 'immutable: supplier bill line % : a bill and a credit note do not mix', NEW."id";
  END IF;
  -- the same lock a reversal takes: a receipt is either billed or reversed
  SELECT m."type"::text AS type, m."status"::text AS status, m."supplierId", m."clientSupplied",
         COALESCE(m."totalCost", 0) AS cost INTO mv
  FROM "StockMovement" m WHERE m."id" = NEW."movementId" FOR NO KEY UPDATE;
  IF NEW."credit" AND (NOT FOUND OR mv.type <> 'RETURN_TO_SUPPLIER' OR mv.status <> 'POSTED' OR mv."clientSupplied") THEN
    RAISE EXCEPTION 'immutable: credit note line % needs a posted return to the supplier', NEW."id";
  END IF;
  IF NOT NEW."credit" AND (NOT FOUND OR mv.type <> 'RECEIPT' OR mv.status <> 'POSTED' OR mv."clientSupplied") THEN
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

-- ── Overtime keeps the schedule it was recorded under (owner, 2026-12-27) ──
ALTER TABLE "OvertimeRequest" ADD CONSTRAINT overtime_request_schedule CHECK (
  ("scheduleStart" IS NULL) = ("scheduleEnd" IS NULL)
  AND ("scheduleStart" IS NULL OR ("scheduleStart" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "scheduleEnd" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')));

-- ═════════════════════════════ fast_estimate (20261227150000) ═════════════════════════════
-- Supersedes estimate_line_qty_positive.

-- ── Take-off (الحصر) ──
-- A quantity measured from the rooms may be zero while drafting (this apartment has no balcony); a version with such
-- a line cannot leave its draft.
ALTER TABLE "EstimateLine" DROP CONSTRAINT estimate_line_qty_positive;
ALTER TABLE "EstimateLine" ADD CONSTRAINT estimate_line_qty_non_negative CHECK ("qty" >= 0);
ALTER TABLE "EstimateLine" ADD CONSTRAINT estimate_line_takeoff CHECK (
  "takeoffFactor" > 0 AND "clientMaterialsCost" >= 0
  AND ("basis" IS NULL OR btrim("basis") <> '') AND ("lineKey" IS NULL OR btrim("lineKey") <> ''));
-- one line per key in a version: the comparison of versions pairs lines by it
CREATE UNIQUE INDEX estimate_line_key_once ON "EstimateLine" ("versionId", "lineKey") WHERE "lineKey" IS NOT NULL;
ALTER TABLE "CatalogItem" ADD CONSTRAINT catalog_item_takeoff_factor CHECK ("takeoffFactor" > 0);
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_client_materials CHECK (
  "clientMaterialsTotal" >= 0 AND "waterproofUpstand" >= 0 AND "waterproofUpstand" <= 5);

ALTER TABLE "EstimateRoom" ADD CONSTRAINT estimate_room_values CHECK (
  btrim("nameAr") <> '' AND "count" BETWEEN 1 AND 500
  AND COALESCE("length", 0) >= 0 AND COALESCE("width", 0) >= 0 AND COALESCE("height", 0) >= 0
  AND COALESCE("tileHeight", 0) >= 0
  AND COALESCE("floorArea", 0) >= 0 AND COALESCE("perimeter", 0) >= 0 AND "ceilingDrop" >= 0
  AND "doorCount" >= 0 AND "doorWidth" >= 0 AND "doorHeight" >= 0
  AND "windowCount" >= 0 AND "windowWidth" >= 0 AND "windowHeight" >= 0
  AND "lightPoints" >= 0 AND "socketPoints" >= 0 AND "waterPoints" >= 0 AND "acUnits" >= 0);
-- frozen with its version, like the sections
CREATE TRIGGER estimate_room_sent_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "EstimateRoom"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_estimate_child_change();

CREATE OR REPLACE FUNCTION forbid_zero_estimate_lines() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "EstimateLine" l WHERE l."versionId" = NEW."id" AND l."qty" = 0) THEN
    RAISE EXCEPTION 'immutable: estimate version % has lines with no quantity; it stays a draft', NEW."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER estimate_version_no_zero_lines
  BEFORE UPDATE OF "status" ON "EstimateVersion"
  FOR EACH ROW WHEN (OLD."status" = 'DRAFT' AND NEW."status" <> 'DRAFT')
  EXECUTE FUNCTION forbid_zero_estimate_lines();

-- ── What the client buys himself ──
ALTER TABLE "ClientPurchase" ADD CONSTRAINT client_purchase_values CHECK (
  btrim("supplierName") <> '' AND "linesTotal" >= 0 AND "netTotal" >= 0
  AND ("state" <> 'NO_VALUE' OR "netTotal" = 0));
ALTER TABLE "ClientPurchaseLine" ADD CONSTRAINT client_purchase_line_values CHECK (
  btrim("descriptionAr") <> '' AND "qty" > 0 AND "unitPrice" >= 0 AND "amount" >= 0 AND "netAmount" >= 0);
ALTER TABLE "ClientPurchasePayment" ADD CONSTRAINT client_purchase_payment_amount CHECK ("amount" > 0);

-- ═════════════════════════════ measure_sheets (20261231090000) ═════════════════════════════

-- ── Measure sheets (كشوف الحصر) ──
-- a line is measured from a sheet exactly when it names one; a catalog item can't: a sheet belongs to one version
ALTER TABLE "EstimateLine" ADD CONSTRAINT estimate_line_measure_sheet CHECK (
  ("takeoffMeasure" IS NOT DISTINCT FROM 'SHEET') = ("measureSheetId" IS NOT NULL));
ALTER TABLE "CatalogItem" ADD CONSTRAINT catalog_item_measure CHECK ("takeoffMeasure" IS DISTINCT FROM 'SHEET');
ALTER TABLE "EstimateMeasureSheet" ADD CONSTRAINT estimate_measure_sheet_values CHECK (
  btrim("nameAr") <> '' AND btrim("unitCode") <> '');
ALTER TABLE "EstimateMeasureRow" ADD CONSTRAINT estimate_measure_row_values CHECK (
  COALESCE("count", "length", "width", "height") IS NOT NULL
  AND COALESCE("count", 0) >= 0 AND COALESCE("length", 0) >= 0
  AND COALESCE("width", 0) >= 0 AND COALESCE("height", 0) >= 0
  AND ("place" IS NULL OR btrim("place") <> '') AND ("label" IS NULL OR btrim("label") <> ''));
ALTER TABLE "EstimateRoomOpening" ADD CONSTRAINT estimate_room_opening_values CHECK (
  "count" BETWEEN 1 AND 999 AND "width" > 0 AND "height" > 0);
ALTER TABLE "EstimateRoom" ADD CONSTRAINT estimate_room_more CHECK (
  ("level" IS NULL OR btrim("level") <> '') AND "floors" BETWEEN 1 AND 99
  AND COALESCE("waterproofHeight", 0) BETWEEN 0 AND 5);

-- ── Pictures printed in the estimate ──
CREATE UNIQUE INDEX estimate_photo_one_cover ON "EstimatePhoto" ("versionId") WHERE "sectionId" IS NULL;
ALTER TABLE "EstimatePhoto" ADD CONSTRAINT estimate_photo_caption CHECK (
  "captionAr" IS NULL OR btrim("captionAr") <> '');

-- frozen with their version, like the sections
CREATE TRIGGER estimate_measure_sheet_sent_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "EstimateMeasureSheet"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_estimate_child_change();
CREATE TRIGGER estimate_photo_sent_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "EstimatePhoto"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_estimate_child_change();

-- EstimateMeasureRow: never moves to another sheet; frozen with the version of its sheet.
CREATE OR REPLACE FUNCTION forbid_sent_estimate_measure_row_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."sheetId" IS DISTINCT FROM OLD."sheetId" THEN
    RAISE EXCEPTION 'immutable: measure row % cannot move to another sheet', OLD."id";
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM assert_estimate_version_editable((SELECT s."versionId" FROM "EstimateMeasureSheet" s WHERE s."id" = OLD."sheetId"));
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM assert_estimate_version_editable((SELECT s."versionId" FROM "EstimateMeasureSheet" s WHERE s."id" = NEW."sheetId"));
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER estimate_measure_row_sent_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "EstimateMeasureRow"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_estimate_measure_row_change();

-- EstimateRoomOpening: never moves to another room; frozen with the version of its room.
CREATE OR REPLACE FUNCTION forbid_sent_estimate_room_opening_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."roomId" IS DISTINCT FROM OLD."roomId" THEN
    RAISE EXCEPTION 'immutable: room opening % cannot move to another room', OLD."id";
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM assert_estimate_version_editable((SELECT r."versionId" FROM "EstimateRoom" r WHERE r."id" = OLD."roomId"));
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM assert_estimate_version_editable((SELECT r."versionId" FROM "EstimateRoom" r WHERE r."id" = NEW."roomId"));
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER estimate_room_opening_sent_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "EstimateRoomOpening"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_estimate_room_opening_change();

-- ── What is held back from a contractor until hand-over ──
ALTER TABLE "ContractorAssignment" ADD CONSTRAINT contractor_assignment_retention CHECK (
  "retentionPct" >= 0 AND "retentionPct" <= 100);
