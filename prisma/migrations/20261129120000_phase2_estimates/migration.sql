-- Phase 2 estimates: decision provenance, optimistic concurrency, price-source FKs, pre-send freeze.
-- CreateEnum
CREATE TYPE "EstimateDecisionChannel" AS ENUM ('STAFF_RECORDED', 'PORTAL');

-- AlterTable
ALTER TABLE "EstimateVersion" ADD COLUMN     "decidedById" TEXT,
ADD COLUMN     "decisionChannel" "EstimateDecisionChannel",
ADD COLUMN     "decisionEvidenceAssetId" TEXT,
ADD COLUMN     "editRevision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "rejectedAt" TIMESTAMPTZ(6);

-- CreateIndex
CREATE INDEX "EstimateLine_laborRateId_idx" ON "EstimateLine"("laborRateId");

-- CreateIndex
CREATE INDEX "EstimateLineComponent_materialPriceId_idx" ON "EstimateLineComponent"("materialPriceId");

-- CreateIndex
CREATE INDEX "EstimateVersion_decisionEvidenceAssetId_idx" ON "EstimateVersion"("decisionEvidenceAssetId");

-- AddForeignKey
ALTER TABLE "EstimateVersion" ADD CONSTRAINT "EstimateVersion_decisionEvidenceAssetId_fkey" FOREIGN KEY ("decisionEvidenceAssetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateLine" ADD CONSTRAINT "EstimateLine_laborRateId_fkey" FOREIGN KEY ("laborRateId") REFERENCES "LaborRate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateLineComponent" ADD CONSTRAINT "EstimateLineComponent_materialPriceId_fkey" FOREIGN KEY ("materialPriceId") REFERENCES "MaterialPrice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ───────────── Raw SQL (catalogued in prisma/sql/constraints.sql, section "phase2_estimates") ─────────────

-- Money and reasons on estimate versions / lines / components
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_discount_non_negative CHECK ("discountAmount" >= 0);
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_totals_non_negative
  CHECK ("subtotalMaterials" >= 0 AND "subtotalLabor" >= 0 AND "directCost" >= 0 AND "supervisionAmount" >= 0
         AND "taxAmount" >= 0 AND "grandTotal" >= 0);
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_reasons_not_blank
  CHECK (("discountReason" IS NULL OR btrim("discountReason") <> '')
     AND ("rejectedReason" IS NULL OR btrim("rejectedReason") <> ''));
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_edit_revision_non_negative CHECK ("editRevision" >= 0);
-- A decision (ACCEPTED/REJECTED) carries its channel, who decided/recorded it and when.
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_decision_provenance
  CHECK (("status" NOT IN ('ACCEPTED', 'REJECTED')) OR ("decisionChannel" IS NOT NULL AND "decidedById" IS NOT NULL));
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_rejected_at
  CHECK (("status" <> 'REJECTED') OR ("rejectedAt" IS NOT NULL AND "rejectedReason" IS NOT NULL));

ALTER TABLE "EstimateLine" ADD CONSTRAINT estimate_line_costs_non_negative
  CHECK ("laborUnitCostSnapshot" >= 0 AND "materialUnitCostSnapshot" >= 0 AND "computedUnitPrice" >= 0
         AND "lineTotal" >= 0 AND ("overrideUnitPrice" IS NULL OR "overrideUnitPrice" >= 0));
ALTER TABLE "EstimateLine" ADD CONSTRAINT estimate_line_override_reason_not_blank
  CHECK ("overrideReason" IS NULL OR btrim("overrideReason") <> '');
ALTER TABLE "EstimateLine" ADD CONSTRAINT estimate_line_description_not_blank CHECK (btrim("descriptionSnapshotAr") <> '');

ALTER TABLE "EstimateLineComponent" ADD CONSTRAINT estimate_line_component_values
  CHECK ("qtyPerUnit" > 0 AND "wastePct" >= 0 AND "wastePct" <= 100 AND "unitPriceSnapshot" >= 0
         AND "totalQty" >= 0 AND "totalCost" >= 0);

-- At most one open version (DRAFT / IN_REVIEW / APPROVED_INTERNAL) per estimate.
CREATE UNIQUE INDEX estimate_one_open_version
  ON "EstimateVersion" ("estimateId")
  WHERE "status" IN ('DRAFT', 'IN_REVIEW', 'APPROVED_INTERNAL');

-- Children are frozen once the version is in review, approved, or sent (the approved content is what gets sent).
-- "Return for changes" moves the header back to DRAFT first; that unfreezes the children again.
CREATE OR REPLACE FUNCTION assert_estimate_version_editable(version_id text) RETURNS void AS $$
DECLARE st text; sent timestamptz;
BEGIN
  IF version_id IS NULL THEN RETURN; END IF;
  SELECT v."status"::text, v."sentAt" INTO st, sent
  FROM "EstimateVersion" v WHERE v."id" = version_id
  FOR NO KEY UPDATE;
  -- NOT FOUND → the version is being deleted in this transaction (cascade from a draft); allow.
  IF NOT FOUND THEN RETURN; END IF;
  IF sent IS NOT NULL OR st IN ('SENT', 'ACCEPTED') THEN
    RAISE EXCEPTION 'immutable: estimate version % has been sent; create a new version', version_id;
  END IF;
  IF st IN ('IN_REVIEW', 'APPROVED_INTERNAL') THEN
    RAISE EXCEPTION 'immutable: estimate version % is %; return it for changes before editing', version_id, st;
  END IF;
END $$ LANGUAGE plpgsql;

-- EstimateVersion header.
--   Before sending: IN_REVIEW → APPROVED_INTERNAL | DRAFT, APPROVED_INTERNAL → SENT | DRAFT; while IN_REVIEW or
--   APPROVED_INTERNAL the content columns cannot change (only status/submittedAt/pdfAssetIds/editRevision, plus the
--   send columns sentAt/contentHash/validUntil on the move to SENT). DRAFT → IN_REVIEW only (not straight to SENT).
--   After sending (unchanged rules from phase0_ledger_integrity, plus the decision provenance columns): sentAt never
--   changes; SENT → ACCEPTED | REJECTED | SUPERSEDED | EXPIRED, REJECTED | EXPIRED → SUPERSEDED; ACCEPTED is final;
--   decision columns (acceptedAt, acceptedById, rejectedReason, rejectedAt, decisionChannel, decidedById,
--   decisionEvidenceAssetId) are set once, together with ACCEPTED/REJECTED; pdfAssetIds may change.
CREATE OR REPLACE FUNCTION forbid_sent_estimate_version_change() RETURNS trigger AS $$
DECLARE
  decision_cols text[] := ARRAY['acceptedAt', 'acceptedById', 'rejectedReason', 'rejectedAt', 'decisionChannel',
                                'decidedById', 'decisionEvidenceAssetId'];
  c text;
BEGIN
  IF OLD."sentAt" IS NULL THEN
    IF NEW."status" = OLD."status" AND OLD."status" = 'DRAFT' THEN RETURN NEW; END IF;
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
    -- moving back to DRAFT unfreezes; otherwise the reviewed content must stay as it is
    IF NEW."status" = 'DRAFT' THEN RETURN NEW; END IF;
    IF (to_jsonb(NEW) - 'status' - 'submittedAt' - 'pdfAssetIds' - 'editRevision' - 'sentAt' - 'contentHash' - 'validUntil')
       <> (to_jsonb(OLD) - 'status' - 'submittedAt' - 'pdfAssetIds' - 'editRevision' - 'sentAt' - 'contentHash' - 'validUntil') THEN
      RAISE EXCEPTION 'immutable: estimate version % is %; return it for changes before editing', OLD."id", OLD."status";
    END IF;
    IF NEW."status" <> 'SENT' AND (NEW."contentHash" IS DISTINCT FROM OLD."contentHash" OR NEW."validUntil" IS DISTINCT FROM OLD."validUntil") THEN
      RAISE EXCEPTION 'immutable: estimate version % : contentHash and validUntil are written when sending', OLD."id";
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
  IF ((NEW."acceptedAt" IS DISTINCT FROM OLD."acceptedAt" OR NEW."acceptedById" IS DISTINCT FROM OLD."acceptedById")
      AND NEW."status" <> 'ACCEPTED')
     OR ((NEW."rejectedReason" IS DISTINCT FROM OLD."rejectedReason" OR NEW."rejectedAt" IS DISTINCT FROM OLD."rejectedAt")
      AND NEW."status" <> 'REJECTED') THEN
    RAISE EXCEPTION 'immutable: estimate version % : acceptance details go with ACCEPTED, the rejection with REJECTED', OLD."id";
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'pdfAssetIds' - 'acceptedAt' - 'acceptedById' - 'rejectedReason' - 'rejectedAt'
        - 'decisionChannel' - 'decidedById' - 'decisionEvidenceAssetId')
     <> (to_jsonb(OLD) - 'status' - 'pdfAssetIds' - 'acceptedAt' - 'acceptedById' - 'rejectedReason' - 'rejectedAt'
        - 'decisionChannel' - 'decidedById' - 'decisionEvidenceAssetId') THEN
    RAISE EXCEPTION 'immutable: estimate version % has been sent; only status, the client decision and PDF fields can change', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- A version in review / approved cannot be deleted either (sent ones already could not).
CREATE OR REPLACE FUNCTION forbid_sent_estimate_version_delete() RETURNS trigger AS $$
BEGIN
  IF OLD."sentAt" IS NOT NULL OR OLD."status" IN ('IN_REVIEW', 'APPROVED_INTERNAL', 'SENT', 'ACCEPTED') THEN
    RAISE EXCEPTION 'immutable: estimate version % is %; it cannot be deleted', OLD."id", OLD."status";
  END IF;
  RETURN OLD;
END $$ LANGUAGE plpgsql;
