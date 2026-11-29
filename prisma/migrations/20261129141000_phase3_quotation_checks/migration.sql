-- Phase 3 follow-up (schema-guardian): quotation decision/send/replacement columns only with their status;
-- QuotationLine.serviceId Restrict (services are archived, never deleted).
-- DropForeignKey
ALTER TABLE "QuotationLine" DROP CONSTRAINT "QuotationLine_serviceId_fkey";

-- AddForeignKey
ALTER TABLE "QuotationLine" ADD CONSTRAINT "QuotationLine_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "Quotation" ADD CONSTRAINT quotation_decided_by_with_decision
  CHECK (("status" IN ('ACCEPTED', 'REJECTED', 'INVOICED')) = ("decidedById" IS NOT NULL));
ALTER TABLE "Quotation" ADD CONSTRAINT quotation_reject_reason_only_rejected
  CHECK ("status" = 'REJECTED' OR "rejectReason" IS NULL);
ALTER TABLE "Quotation" ADD CONSTRAINT quotation_replaced_only_rejected
  CHECK ("replacedById" IS NULL OR "status" = 'REJECTED');
ALTER TABLE "Quotation" ADD CONSTRAINT quotation_hash_iff_sent
  CHECK (("sentAt" IS NULL) = ("contentHash" IS NULL) AND ("sentAt" IS NULL OR "sentById" IS NOT NULL));
