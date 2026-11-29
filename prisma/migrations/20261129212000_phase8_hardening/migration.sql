-- AlterTable
ALTER TABLE "Payslip" ADD COLUMN     "bankAccountNoSnapshot" TEXT,
ADD COLUMN     "bankNameSnapshot" TEXT,
ADD COLUMN     "paymentMethodSnapshot" "PaymentMethod";


-- Backfill the snapshot for runs that are not locked yet (locked runs keep their rows untouched).
UPDATE "Payslip" p SET "paymentMethodSnapshot" = e."paymentMethod", "bankNameSnapshot" = e."bankName",
  "bankAccountNoSnapshot" = e."bankAccountNo"
FROM "Employee" e, "PayrollRun" r
WHERE e."id" = p."employeeId" AND r."id" = p."runId" AND r."status" NOT IN ('LOCKED', 'PAID');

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
