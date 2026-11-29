
-- CreateEnum
CREATE TYPE "ExceptionResolution" AS ENUM ('DISMISS', 'LEAVE', 'MISSION', 'CONFIRM', 'AUTO_CLEARED');

-- AlterEnum
ALTER TYPE "PingStatus" ADD VALUE 'CANCELLED';

-- DropForeignKey
ALTER TABLE "FingerprintRow" DROP CONSTRAINT "FingerprintRow_importId_fkey";

-- DropForeignKey
ALTER TABLE "GeofenceCheck" DROP CONSTRAINT "GeofenceCheck_sessionId_fkey";

-- DropIndex
DROP INDEX "LocationPing_sessionId_idx";

-- AlterTable
ALTER TABLE "AttendanceChallenge" ADD COLUMN     "sessionId" TEXT;

-- AlterTable
ALTER TABLE "AttendanceDay" ADD COLUMN     "exceptionsCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "inputsHash" TEXT;

-- AlterTable
ALTER TABLE "AttendanceException" ADD COLUMN     "dedupeKey" TEXT NOT NULL,
ADD COLUMN     "projectId" TEXT,
ADD COLUMN     "resolutionKind" "ExceptionResolution";

-- AlterTable
ALTER TABLE "AttendanceSession" ADD COLUMN     "checkOutClientMutationId" TEXT,
ADD COLUMN     "closeReason" TEXT,
ADD COLUMN     "closedById" TEXT;

-- AlterTable
ALTER TABLE "Device" ADD COLUMN     "approvedAt" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "FingerprintImport" ADD COLUMN     "fileSha256" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "GeofenceCheck" ADD COLUMN     "clientMutationId" TEXT,
ADD COLUMN     "pingId" TEXT,
ADD COLUMN     "rules" JSONB,
ADD COLUMN     "selfieAssetId" TEXT,
ADD COLUMN     "shortfallM" INTEGER,
ADD COLUMN     "sitePhotoAssetId" TEXT;

-- AlterTable
ALTER TABLE "LeaveRecord" ADD COLUMN     "sourceExceptionId" TEXT;

-- AlterTable
ALTER TABLE "LocationPing" ADD COLUMN     "clientMutationId" TEXT,
ADD COLUMN     "lateUntil" TIMESTAMPTZ(6),
ADD COLUMN     "okUntil" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "MediaAsset" ADD COLUMN     "sha256" TEXT;

-- AlterTable
ALTER TABLE "MorningStatus" ADD COLUMN     "capturedAt" TIMESTAMPTZ(6),
ADD COLUMN     "clientMutationId" TEXT,
ADD COLUMN     "late" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "PushSubscription" ADD COLUMN     "disabledAt" TIMESTAMPTZ(6);

-- CreateIndex
CREATE INDEX "AttendanceChallenge_projectId_idx" ON "AttendanceChallenge"("projectId");

-- CreateIndex
CREATE INDEX "AttendanceChallenge_pingId_idx" ON "AttendanceChallenge"("pingId");

-- CreateIndex
CREATE INDEX "AttendanceChallenge_sessionId_idx" ON "AttendanceChallenge"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceException_dedupeKey_key" ON "AttendanceException"("dedupeKey");

-- CreateIndex
CREATE INDEX "AttendanceException_projectId_idx" ON "AttendanceException"("projectId");

-- CreateIndex
CREATE INDEX "AttendanceException_resolvedById_idx" ON "AttendanceException"("resolvedById");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceSession_checkOutClientMutationId_key" ON "AttendanceSession"("checkOutClientMutationId");

-- CreateIndex
CREATE INDEX "AttendanceSession_checkInDeviceId_idx" ON "AttendanceSession"("checkInDeviceId");

-- CreateIndex
CREATE UNIQUE INDEX "FingerprintImport_fileSha256_key" ON "FingerprintImport"("fileSha256");

-- CreateIndex
CREATE INDEX "FingerprintImport_importedById_idx" ON "FingerprintImport"("importedById");

-- CreateIndex
CREATE UNIQUE INDEX "FingerprintRow_rawEmployeeRef_punchedAt_key" ON "FingerprintRow"("rawEmployeeRef", "punchedAt");

-- CreateIndex
CREATE UNIQUE INDEX "GeofenceCheck_clientMutationId_key" ON "GeofenceCheck"("clientMutationId");

-- CreateIndex
CREATE INDEX "GeofenceCheck_projectId_idx" ON "GeofenceCheck"("projectId");

-- CreateIndex
CREATE INDEX "GeofenceCheck_pingId_idx" ON "GeofenceCheck"("pingId");

-- CreateIndex
CREATE INDEX "GeofenceCheck_selfieAssetId_idx" ON "GeofenceCheck"("selfieAssetId");

-- CreateIndex
CREATE INDEX "GeofenceCheck_sitePhotoAssetId_idx" ON "GeofenceCheck"("sitePhotoAssetId");

-- CreateIndex
CREATE INDEX "LeaveRecord_sourceExceptionId_idx" ON "LeaveRecord"("sourceExceptionId");

-- CreateIndex
CREATE UNIQUE INDEX "LocationPing_checkId_key" ON "LocationPing"("checkId");

-- CreateIndex
CREATE UNIQUE INDEX "LocationPing_clientMutationId_key" ON "LocationPing"("clientMutationId");

-- CreateIndex
CREATE INDEX "LocationPing_sessionId_scheduledAt_idx" ON "LocationPing"("sessionId", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "MorningStatus_clientMutationId_key" ON "MorningStatus"("clientMutationId");

-- CreateIndex
CREATE INDEX "MorningStatus_postedById_idx" ON "MorningStatus"("postedById");

-- CreateIndex
CREATE INDEX "PushSubscription_deviceId_idx" ON "PushSubscription"("deviceId");

-- AddForeignKey
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceChallenge" ADD CONSTRAINT "AttendanceChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceChallenge" ADD CONSTRAINT "AttendanceChallenge_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceChallenge" ADD CONSTRAINT "AttendanceChallenge_pingId_fkey" FOREIGN KEY ("pingId") REFERENCES "LocationPing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceChallenge" ADD CONSTRAINT "AttendanceChallenge_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AttendanceSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceSession" ADD CONSTRAINT "AttendanceSession_checkInDeviceId_fkey" FOREIGN KEY ("checkInDeviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeofenceCheck" ADD CONSTRAINT "GeofenceCheck_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AttendanceSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeofenceCheck" ADD CONSTRAINT "GeofenceCheck_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeofenceCheck" ADD CONSTRAINT "GeofenceCheck_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeofenceCheck" ADD CONSTRAINT "GeofenceCheck_pingId_fkey" FOREIGN KEY ("pingId") REFERENCES "LocationPing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeofenceCheck" ADD CONSTRAINT "GeofenceCheck_selfieAssetId_fkey" FOREIGN KEY ("selfieAssetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeofenceCheck" ADD CONSTRAINT "GeofenceCheck_sitePhotoAssetId_fkey" FOREIGN KEY ("sitePhotoAssetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationPing" ADD CONSTRAINT "LocationPing_checkId_fkey" FOREIGN KEY ("checkId") REFERENCES "GeofenceCheck"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MorningStatus" ADD CONSTRAINT "MorningStatus_postedById_fkey" FOREIGN KEY ("postedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceException" ADD CONSTRAINT "AttendanceException_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceException" ADD CONSTRAINT "AttendanceException_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FingerprintImport" ADD CONSTRAINT "FingerprintImport_importedById_fkey" FOREIGN KEY ("importedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FingerprintRow" ADD CONSTRAINT "FingerprintRow_importId_fkey" FOREIGN KEY ("importId") REFERENCES "FingerprintImport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRecord" ADD CONSTRAINT "LeaveRecord_sourceExceptionId_fkey" FOREIGN KEY ("sourceExceptionId") REFERENCES "AttendanceException"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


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
