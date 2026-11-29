-- Phase 3: CRM (stage history, visits enum, owner FKs), services, quotation guards, invoice discount; estimate send snapshot.
-- CreateEnum
CREATE TYPE "VisitStatus" AS ENUM ('SCHEDULED', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LostReason" AS ENUM ('PRICE', 'NO_REPLY', 'COMPETITOR', 'POSTPONED', 'OTHER');

-- CreateEnum
CREATE TYPE "StageChangeSource" AS ENUM ('AUTO', 'MANUAL');

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "lostReasonCode" "LostReason",
ADD COLUMN     "stageChangedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "EstimateVersion" ADD COLUMN     "areaM2Snapshot" DECIMAL(14,3),
ADD COLUMN     "billToAddressSnapshot" TEXT,
ADD COLUMN     "billToNameSnapshot" TEXT,
ADD COLUMN     "billToPhoneSnapshot" TEXT,
ADD COLUMN     "regionNameSnapshot" TEXT,
ADD COLUMN     "titleSnapshot" TEXT;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "discount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Quotation" ADD COLUMN     "billToAddressSnapshot" TEXT,
ADD COLUMN     "billToNameSnapshot" TEXT,
ADD COLUMN     "billToPhoneSnapshot" TEXT,
ADD COLUMN     "contentHash" TEXT,
ADD COLUMN     "decidedById" TEXT,
ADD COLUMN     "discountReason" TEXT,
ADD COLUMN     "editRevision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "rejectReason" TEXT,
ADD COLUMN     "rejectedAt" TIMESTAMPTZ(6),
ADD COLUMN     "replacedById" TEXT,
ADD COLUMN     "sentById" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "QuotationLine" ADD COLUMN     "basisSnapshot" "ServiceBasis" NOT NULL DEFAULT 'FIXED';

-- AlterTable
ALTER TABLE "Service" ADD COLUMN     "code" TEXT,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "SiteVisit" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "quotationId" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN   "status" DROP DEFAULT;
-- keep existing rows: cast the text status to the new enum (hand-edited from Prisma's drop + add)
ALTER TABLE "SiteVisit" ALTER COLUMN "status" TYPE "VisitStatus" USING "status"::"VisitStatus",
ALTER COLUMN "status" SET DEFAULT 'SCHEDULED';

-- CreateTable
CREATE TABLE "ClientStageChange" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "fromStage" "ClientStage",
    "toStage" "ClientStage" NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT,
    "source" "StageChangeSource" NOT NULL,
    "event" TEXT,
    "entityType" TEXT,
    "entityId" TEXT,
    "reason" TEXT,

    CONSTRAINT "ClientStageChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClientStageChange_toStage_at_idx" ON "ClientStageChange"("toStage", "at");

-- CreateIndex
CREATE INDEX "ClientStageChange_clientId_at_idx" ON "ClientStageChange"("clientId", "at");

-- CreateIndex
CREATE INDEX "Client_nextActionAt_idx" ON "Client"("nextActionAt");

-- CreateIndex
CREATE INDEX "Quotation_replacedById_idx" ON "Quotation"("replacedById");

-- CreateIndex
CREATE UNIQUE INDEX "Service_code_key" ON "Service"("code");

-- CreateIndex
CREATE UNIQUE INDEX "SiteVisit_quotationId_key" ON "SiteVisit"("quotationId");

-- CreateIndex
CREATE INDEX "SiteVisit_scheduledAt_idx" ON "SiteVisit"("scheduledAt");

-- AddForeignKey
ALTER TABLE "Client" ADD CONSTRAINT "Client_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientStageChange" ADD CONSTRAINT "ClientStageChange_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteVisit" ADD CONSTRAINT "SiteVisit_engineerId_fkey" FOREIGN KEY ("engineerId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteVisit" ADD CONSTRAINT "SiteVisit_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "Quotation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_replacedById_fkey" FOREIGN KEY ("replacedById") REFERENCES "Quotation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ───────────── Raw SQL (catalogued in prisma/sql/constraints.sql, section "phase3_crm_quotations") ─────────────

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
-- Backfill versions sent before this migration (their estimate/client rows have not changed yet). The freeze trigger is
-- switched off for this one statement only; nothing else runs in between.
ALTER TABLE "EstimateVersion" DISABLE TRIGGER estimate_version_sent_update_guard;
UPDATE "EstimateVersion" v SET
  "titleSnapshot" = e."title",
  "areaM2Snapshot" = e."areaM2",
  "regionNameSnapshot" = r."nameAr",
  "billToNameSnapshot" = c."name",
  "billToPhoneSnapshot" = c."phone",
  "billToAddressSnapshot" = c."address"
FROM "Estimate" e
JOIN "Region" r ON TRUE
LEFT JOIN "Client" c ON c."id" = e."clientId"
WHERE v."estimateId" = e."id" AND r."id" = v."regionId" AND v."sentAt" IS NOT NULL AND v."titleSnapshot" IS NULL;
ALTER TABLE "EstimateVersion" ENABLE TRIGGER estimate_version_sent_update_guard;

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
