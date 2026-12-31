-- AlterTable
ALTER TABLE "PurchaseInvoice" ADD COLUMN "credit" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PurchaseInvoiceLine" ADD COLUMN "credit" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "OvertimeRequest" ADD COLUMN "scheduleStart" TEXT, ADD COLUMN "scheduleEnd" TEXT;

-- Requests recorded before today: the schedule in force now is the only one known (what payroll used until now).
-- Only the two new columns are written, so the guards (decided requests, frozen months) step aside for this statement.
ALTER TABLE "OvertimeRequest" DISABLE TRIGGER overtime_request_guard;
ALTER TABLE "OvertimeRequest" DISABLE TRIGGER overtime_request_payroll_lock;
UPDATE "OvertimeRequest" o SET "scheduleStart" = s."startTime", "scheduleEnd" = s."endTime"
FROM "Employee" e JOIN "WorkSchedule" s ON s."id" = e."scheduleId" WHERE e."id" = o."employeeId";
ALTER TABLE "OvertimeRequest" ENABLE TRIGGER overtime_request_guard;
ALTER TABLE "OvertimeRequest" ENABLE TRIGGER overtime_request_payroll_lock;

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
