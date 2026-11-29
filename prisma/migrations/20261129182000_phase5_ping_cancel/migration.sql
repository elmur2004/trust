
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
