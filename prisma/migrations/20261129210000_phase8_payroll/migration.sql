
-- AlterTable
ALTER TABLE "CustodyTransaction" ADD COLUMN     "payslipLineId" TEXT;

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "bankAccountNo" TEXT,
ADD COLUMN     "bankName" TEXT;

-- AlterTable
ALTER TABLE "OvertimeRequest" ADD COLUMN     "capturedAt" TIMESTAMPTZ(6),
ADD COLUMN     "clientMutationId" TEXT,
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "decidedAt" TIMESTAMPTZ(6),
ADD COLUMN     "decisionNote" TEXT;

-- AlterTable
ALTER TABLE "PayrollDispute" ADD COLUMN     "createdById" TEXT NOT NULL,
ADD COLUMN     "outcome" TEXT;

-- AlterTable
ALTER TABLE "PayrollRun" ADD COLUMN     "accountantReviewedAt" TIMESTAMPTZ(6),
ADD COLUMN     "accountantReviewedById" TEXT,
ADD COLUMN     "computeRevision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "managerReviewedAt" TIMESTAMPTZ(6),
ADD COLUMN     "managerReviewedById" TEXT,
ADD COLUMN     "ownerApprovedAt" TIMESTAMPTZ(6),
ADD COLUMN     "ownerApprovedById" TEXT,
ADD COLUMN     "paidAt" TIMESTAMPTZ(6),
ADD COLUMN     "paidById" TEXT,
ADD COLUMN     "totalDeductions" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "totalEarnings" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "windowHours" INTEGER;

-- AlterTable
ALTER TABLE "Payslip" ADD COLUMN     "adjustedAfterApproval" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "anomalies" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "inputsHash" TEXT;

-- AlterTable
ALTER TABLE "PayslipLine" ADD COLUMN     "lineKey" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "SalaryHistory" ADD COLUMN     "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "PayrollComment" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "payslipId" TEXT,
    "lineKey" TEXT,
    "authorId" TEXT NOT NULL,
    "authorRole" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "resolvedAt" TIMESTAMPTZ(6),
    "resolvedById" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollAdjustment" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "sourceRunId" TEXT NOT NULL,
    "sourceDisputeId" TEXT,
    "consumedRunId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PayrollComment_runId_resolvedAt_idx" ON "PayrollComment"("runId", "resolvedAt");

-- CreateIndex
CREATE INDEX "PayrollComment_payslipId_idx" ON "PayrollComment"("payslipId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollAdjustment_sourceDisputeId_key" ON "PayrollAdjustment"("sourceDisputeId");

-- CreateIndex
CREATE INDEX "PayrollAdjustment_employeeId_consumedRunId_idx" ON "PayrollAdjustment"("employeeId", "consumedRunId");

-- CreateIndex
CREATE INDEX "PayrollAdjustment_sourceRunId_idx" ON "PayrollAdjustment"("sourceRunId");

-- CreateIndex
CREATE INDEX "PayrollAdjustment_consumedRunId_idx" ON "PayrollAdjustment"("consumedRunId");

-- CreateIndex
CREATE UNIQUE INDEX "CustodyTransaction_payslipLineId_key" ON "CustodyTransaction"("payslipLineId");

-- CreateIndex
CREATE UNIQUE INDEX "OvertimeRequest_clientMutationId_key" ON "OvertimeRequest"("clientMutationId");

-- CreateIndex
CREATE UNIQUE INDEX "PayslipLine_payslipId_lineKey_key" ON "PayslipLine"("payslipId", "lineKey");

-- AddForeignKey
ALTER TABLE "PayrollComment" ADD CONSTRAINT "PayrollComment_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PayrollRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollComment" ADD CONSTRAINT "PayrollComment_payslipId_fkey" FOREIGN KEY ("payslipId") REFERENCES "Payslip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_sourceRunId_fkey" FOREIGN KEY ("sourceRunId") REFERENCES "PayrollRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_sourceDisputeId_fkey" FOREIGN KEY ("sourceDisputeId") REFERENCES "PayrollDispute"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_consumedRunId_fkey" FOREIGN KEY ("consumedRunId") REFERENCES "PayrollRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustodyTransaction" ADD CONSTRAINT "CustodyTransaction_payslipLineId_fkey" FOREIGN KEY ("payslipLineId") REFERENCES "PayslipLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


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
