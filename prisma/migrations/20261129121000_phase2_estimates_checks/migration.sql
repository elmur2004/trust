-- Phase 2 follow-up (schema-guardian): send and decision columns can only be filled together with their status,
-- so a DRAFT (or a copy of one) can never carry a stale contentHash or a pre-filled acceptance.
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_hash_iff_sent
  CHECK (("sentAt" IS NULL) = ("contentHash" IS NULL));
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_accepted_columns
  CHECK ((("status" = 'ACCEPTED') = ("acceptedAt" IS NOT NULL)) AND (("status" = 'ACCEPTED') = ("acceptedById" IS NOT NULL)));
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_rejected_columns
  CHECK ("status" IN ('REJECTED', 'SUPERSEDED') OR ("rejectedReason" IS NULL AND "rejectedAt" IS NULL));
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_decision_columns
  CHECK ("status" IN ('ACCEPTED', 'REJECTED', 'SUPERSEDED')
         OR ("decisionChannel" IS NULL AND "decidedById" IS NULL AND "decisionEvidenceAssetId" IS NULL));
