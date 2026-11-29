-- AlterTable
ALTER TABLE "ClientPayment" ADD COLUMN     "clientMutationId" TEXT,
ADD COLUMN     "voidedById" TEXT;

-- AlterTable
ALTER TABLE "ConversationMember" ADD COLUMN     "lastSeenAt" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "voidedAt" TIMESTAMPTZ(6),
ADD COLUMN     "voidedById" TEXT;

-- AlterTable
ALTER TABLE "LockSuggestion" ADD COLUMN     "dismissReason" TEXT,
ADD COLUMN     "invoiceId" TEXT,
ADD COLUMN     "snoozedUntil" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "mentionUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "PortalLock" ADD COLUMN     "overrideById" TEXT,
ADD COLUMN     "overrideSetAt" TIMESTAMPTZ(6),
ADD COLUMN     "releaseReason" TEXT;

-- CreateTable
CREATE TABLE "CustodySettlement" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "openingBalance" DECIMAL(14,2) NOT NULL,
    "advances" DECIMAL(14,2) NOT NULL,
    "spends" DECIMAL(14,2) NOT NULL,
    "returns" DECIMAL(14,2) NOT NULL,
    "closingBalance" DECIMAL(14,2) NOT NULL,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustodySettlement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustodySettlement_accountId_createdAt_idx" ON "CustodySettlement"("accountId", "createdAt");

-- CreateIndex
CREATE INDEX "CustodySettlement_createdById_idx" ON "CustodySettlement"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "ClientPayment_clientMutationId_key" ON "ClientPayment"("clientMutationId");

-- CreateIndex
CREATE INDEX "ClientPayment_receiptAssetId_idx" ON "ClientPayment"("receiptAssetId");

-- CreateIndex
CREATE INDEX "ClientPayment_voidedById_idx" ON "ClientPayment"("voidedById");

-- CreateIndex
CREATE INDEX "CustodyTransaction_settlementId_idx" ON "CustodyTransaction"("settlementId");

-- CreateIndex
CREATE INDEX "CustodyTransaction_invoiceAssetId_idx" ON "CustodyTransaction"("invoiceAssetId");

-- CreateIndex
CREATE INDEX "Invoice_voidedById_idx" ON "Invoice"("voidedById");

-- CreateIndex
CREATE INDEX "LockSuggestion_invoiceId_idx" ON "LockSuggestion"("invoiceId");

-- AddForeignKey
ALTER TABLE "CustodySettlement" ADD CONSTRAINT "CustodySettlement_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "CustodyAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustodySettlement" ADD CONSTRAINT "CustodySettlement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustodyTransaction" ADD CONSTRAINT "CustodyTransaction_invoiceAssetId_fkey" FOREIGN KEY ("invoiceAssetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustodyTransaction" ADD CONSTRAINT "CustodyTransaction_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "CustodySettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientPayment" ADD CONSTRAINT "ClientPayment_receiptAssetId_fkey" FOREIGN KEY ("receiptAssetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientPayment" ADD CONSTRAINT "ClientPayment_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LockSuggestion" ADD CONSTRAINT "LockSuggestion_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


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
