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
