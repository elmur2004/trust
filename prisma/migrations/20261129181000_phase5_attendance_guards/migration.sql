
-- DropForeignKey
ALTER TABLE "AttendanceChallenge" DROP CONSTRAINT "AttendanceChallenge_userId_fkey";

-- CreateIndex
CREATE INDEX "AttendanceSession_closedById_idx" ON "AttendanceSession"("closedById");

-- AddForeignKey
ALTER TABLE "AttendanceChallenge" ADD CONSTRAINT "AttendanceChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceSession" ADD CONSTRAINT "AttendanceSession_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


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
