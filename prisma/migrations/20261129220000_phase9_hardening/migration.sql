-- AlterTable
ALTER TABLE "ContractorPayment" ADD COLUMN     "clientMutationId" TEXT;

-- CreateTable
CREATE TABLE "BackupRun" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(6),
    "ok" BOOLEAN,
    "bytes" BIGINT,
    "detail" JSONB,

    CONSTRAINT "BackupRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BackupRun_kind_startedAt_idx" ON "BackupRun"("kind", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ContractorPayment_clientMutationId_key" ON "ContractorPayment"("clientMutationId");

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");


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
