-- Phase 1 follow-up (schema-guardian): optional links of the insert-only price tables and the category tree are
-- Restrict, so deleting a region/supplier/contractor/parent category fails cleanly instead of a SET NULL UPDATE
-- that the price-history trigger would reject. Catalog entities are archived, never deleted.
-- DropForeignKey
ALTER TABLE "ItemCategory" DROP CONSTRAINT "ItemCategory_parentId_fkey";

-- DropForeignKey
ALTER TABLE "LaborRate" DROP CONSTRAINT "LaborRate_contractorId_fkey";

-- DropForeignKey
ALTER TABLE "LaborRate" DROP CONSTRAINT "LaborRate_regionId_fkey";

-- DropForeignKey
ALTER TABLE "MaterialPrice" DROP CONSTRAINT "MaterialPrice_regionId_fkey";

-- DropForeignKey
ALTER TABLE "MaterialPrice" DROP CONSTRAINT "MaterialPrice_supplierId_fkey";

-- AddForeignKey
ALTER TABLE "MaterialPrice" ADD CONSTRAINT "MaterialPrice_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialPrice" ADD CONSTRAINT "MaterialPrice_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemCategory" ADD CONSTRAINT "ItemCategory_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "ItemCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LaborRate" ADD CONSTRAINT "LaborRate_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LaborRate" ADD CONSTRAINT "LaborRate_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "Contractor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

