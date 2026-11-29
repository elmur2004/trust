-- Phase 1 catalog. pg_trgm must exist before the GIN trigram indexes below.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- AlterTable
ALTER TABLE "CatalogItem" ADD COLUMN     "searchKey" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Contractor" ADD COLUMN     "searchKey" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "ItemCategory" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Material" ADD COLUMN     "searchKey" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Supplier" ADD COLUMN     "searchKey" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Unit" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "ContractorRegion" (
    "contractorId" TEXT NOT NULL,
    "regionId" TEXT NOT NULL,

    CONSTRAINT "ContractorRegion_pkey" PRIMARY KEY ("contractorId","regionId")
);

-- CreateIndex
CREATE INDEX "ContractorRegion_regionId_idx" ON "ContractorRegion"("regionId");

-- CreateIndex
CREATE INDEX "CatalogItem_searchKey_idx" ON "CatalogItem" USING GIN ("searchKey" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "Contractor_searchKey_idx" ON "Contractor" USING GIN ("searchKey" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "LaborRate_itemId_contractorId_idx" ON "LaborRate"("itemId", "contractorId");

-- CreateIndex
CREATE INDEX "Material_purchaseUnitId_idx" ON "Material"("purchaseUnitId");

-- CreateIndex
CREATE INDEX "Material_searchKey_idx" ON "Material" USING GIN ("searchKey" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "MaterialPrice_materialId_supplierId_idx" ON "MaterialPrice"("materialId", "supplierId");

-- CreateIndex
CREATE INDEX "MaterialUnitConversion_fromUnitId_idx" ON "MaterialUnitConversion"("fromUnitId");

-- CreateIndex
CREATE INDEX "MaterialUnitConversion_toUnitId_idx" ON "MaterialUnitConversion"("toUnitId");

-- CreateIndex
CREATE INDEX "Supplier_searchKey_idx" ON "Supplier" USING GIN ("searchKey" gin_trgm_ops);

-- AddForeignKey
ALTER TABLE "Material" ADD CONSTRAINT "Material_purchaseUnitId_fkey" FOREIGN KEY ("purchaseUnitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialUnitConversion" ADD CONSTRAINT "MaterialUnitConversion_fromUnitId_fkey" FOREIGN KEY ("fromUnitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialUnitConversion" ADD CONSTRAINT "MaterialUnitConversion_toUnitId_fkey" FOREIGN KEY ("toUnitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractorRegion" ADD CONSTRAINT "ContractorRegion_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "Contractor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractorRegion" ADD CONSTRAINT "ContractorRegion_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ───────────── Raw SQL (catalogued in prisma/sql/constraints.sql, section "phase1_catalog") ─────────────

-- Prices, rates and BOM numbers
ALTER TABLE "MaterialPrice"          ADD CONSTRAINT material_price_non_negative     CHECK ("unitPrice" >= 0);
ALTER TABLE "LaborRate"              ADD CONSTRAINT labor_rate_non_negative         CHECK ("unitRate" >= 0);
ALTER TABLE "CatalogItem"            ADD CONSTRAINT catalog_item_fixed_price_non_negative CHECK ("fixedUnitPrice" IS NULL OR "fixedUnitPrice" >= 0);
ALTER TABLE "Material"               ADD CONSTRAINT material_waste_pct_range        CHECK ("defaultWastePct" >= 0 AND "defaultWastePct" <= 100);
ALTER TABLE "ItemComponent"          ADD CONSTRAINT item_component_waste_pct_range  CHECK ("wastePct" IS NULL OR ("wastePct" >= 0 AND "wastePct" <= 100));
ALTER TABLE "ItemComponent"          ADD CONSTRAINT item_component_qty_positive     CHECK ("qtyPerUnit" > 0);
ALTER TABLE "MaterialUnitConversion" ADD CONSTRAINT unit_conversion_factor_positive CHECK ("factor" > 0);
ALTER TABLE "MaterialUnitConversion" ADD CONSTRAINT unit_conversion_distinct_units  CHECK ("fromUnitId" <> "toUnitId");
ALTER TABLE "Contractor"             ADD CONSTRAINT contractor_rating_range         CHECK ("rating" IS NULL OR "rating" BETWEEN 1 AND 5);
ALTER TABLE "ItemBundle"             ADD CONSTRAINT item_bundle_ratio_positive      CHECK ("qtyRatio" > 0);
ALTER TABLE "ItemBundle"             ADD CONSTRAINT item_bundle_not_self            CHECK ("parentItemId" <> "childItemId");
ALTER TABLE "ItemCategory"           ADD CONSTRAINT item_category_not_self          CHECK ("parentId" IS NULL OR "parentId" <> "id");
ALTER TABLE "CatalogItem"            ADD CONSTRAINT catalog_item_code_not_blank     CHECK ("code" IS NULL OR btrim("code") <> '');
ALTER TABLE "Material"               ADD CONSTRAINT material_code_not_blank         CHECK ("code" IS NULL OR btrim("code") <> '');

-- Price history is insert-only: sent estimate lines keep materialPriceId / laborRateId as their price source,
-- so a price row must never change or disappear. A correction is a newer row (same effectiveFrom → newest createdAt wins).
CREATE OR REPLACE FUNCTION forbid_price_history_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'immutable: % row % is price history; add a newer price instead', TG_TABLE_NAME, OLD."id";
END $$ LANGUAGE plpgsql;

CREATE TRIGGER material_price_insert_only
  BEFORE UPDATE OR DELETE ON "MaterialPrice"
  FOR EACH ROW EXECUTE FUNCTION forbid_price_history_change();

CREATE TRIGGER labor_rate_insert_only
  BEFORE UPDATE OR DELETE ON "LaborRate"
  FOR EACH ROW EXECUTE FUNCTION forbid_price_history_change();
