-- CreateEnum
CREATE TYPE "RoomKind" AS ENUM ('RECEPTION', 'BEDROOM', 'BATHROOM', 'KITCHEN', 'CORRIDOR', 'BALCONY', 'OFFICE', 'OTHER');

-- CreateEnum
CREATE TYPE "TakeoffMeasure" AS ENUM ('FLOOR_AREA', 'CEILING_AREA', 'WALL_AREA', 'WALLS_AND_CEILING', 'WALL_TILES', 'FLOOR_AND_WALL_TILES', 'PERIMETER', 'SKIRTING', 'WATERPROOFING', 'DOOR_COUNT', 'DOOR_WIDTH', 'WINDOW_COUNT', 'WINDOW_AREA', 'ROOM_COUNT', 'LIGHT_POINTS', 'SOCKET_POINTS', 'WATER_POINTS', 'AC_UNITS', 'UNIT_AREA', 'SHEET');

-- CreateEnum
CREATE TYPE "ClientPurchaseKind" AS ENUM ('INVOICE', 'RETURN', 'DEPOSIT');

-- CreateEnum
CREATE TYPE "ClientPurchaseState" AS ENUM ('COUNTED', 'DUPLICATE', 'NO_VALUE', 'OUT_OF_SCOPE');

-- AlterTable
ALTER TABLE "CatalogItem" ADD COLUMN     "takeoffFactor" DECIMAL(14,4) NOT NULL DEFAULT 1,
ADD COLUMN     "takeoffMeasure" "TakeoffMeasure",
ADD COLUMN     "takeoffRooms" "RoomKind"[] DEFAULT ARRAY[]::"RoomKind"[];

-- AlterTable
ALTER TABLE "EstimateLine" ADD COLUMN     "basis" TEXT,
ADD COLUMN     "clientMaterialsCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "clientMaterialsFromPapers" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lineKey" TEXT,
ADD COLUMN     "qtyManual" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "takeoffExtra" DECIMAL(14,3) NOT NULL DEFAULT 0,
ADD COLUMN     "takeoffFactor" DECIMAL(14,4) NOT NULL DEFAULT 1,
ADD COLUMN     "takeoffMeasure" "TakeoffMeasure",
ADD COLUMN     "takeoffRooms" "RoomKind"[] DEFAULT ARRAY[]::"RoomKind"[];

-- AlterTable
ALTER TABLE "EstimateVersion" ADD COLUMN     "clientMaterialsTotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "superviseClientMaterials" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "waterproofUpstand" DECIMAL(14,3) NOT NULL DEFAULT 0.3;

-- CreateTable
CREATE TABLE "EstimateRoom" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "kind" "RoomKind" NOT NULL DEFAULT 'OTHER',
    "count" INTEGER NOT NULL DEFAULT 1,
    "length" DECIMAL(14,3),
    "width" DECIMAL(14,3),
    "height" DECIMAL(14,3),
    "tileHeight" DECIMAL(14,3),
    "floorArea" DECIMAL(14,3),
    "perimeter" DECIMAL(14,3),
    "ceilingDrop" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "doorCount" INTEGER NOT NULL DEFAULT 0,
    "doorWidth" DECIMAL(14,3) NOT NULL DEFAULT 0.9,
    "doorHeight" DECIMAL(14,3) NOT NULL DEFAULT 2.2,
    "windowCount" INTEGER NOT NULL DEFAULT 0,
    "windowWidth" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "windowHeight" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "lightPoints" INTEGER NOT NULL DEFAULT 0,
    "socketPoints" INTEGER NOT NULL DEFAULT 0,
    "waterPoints" INTEGER NOT NULL DEFAULT 0,
    "acUnits" INTEGER NOT NULL DEFAULT 0,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "EstimateRoom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientPurchase" (
    "id" TEXT NOT NULL,
    "estimateId" TEXT NOT NULL,
    "kind" "ClientPurchaseKind" NOT NULL DEFAULT 'INVOICE',
    "state" "ClientPurchaseState" NOT NULL DEFAULT 'COUNTED',
    "supplierName" TEXT NOT NULL,
    "number" TEXT,
    "date" DATE,
    "linesTotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "netTotal" DECIMAL(14,2) NOT NULL,
    "note" TEXT,
    "assetId" TEXT,
    "clientMutationId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ClientPurchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientPurchaseLine" (
    "id" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "code" TEXT,
    "descriptionAr" TEXT NOT NULL,
    "unitCode" TEXT,
    "qty" DECIMAL(14,3) NOT NULL,
    "unitPrice" DECIMAL(14,4) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "netAmount" DECIMAL(14,2) NOT NULL,
    "lineKey" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ClientPurchaseLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientPurchasePayment" (
    "id" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" "PaymentMethod",
    "reference" TEXT,
    "note" TEXT,
    "clientMutationId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientPurchasePayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EstimateRoom_versionId_idx" ON "EstimateRoom"("versionId");

-- CreateIndex
CREATE UNIQUE INDEX "ClientPurchase_clientMutationId_key" ON "ClientPurchase"("clientMutationId");

-- CreateIndex
CREATE INDEX "ClientPurchase_estimateId_date_idx" ON "ClientPurchase"("estimateId", "date");

-- CreateIndex
CREATE INDEX "ClientPurchase_assetId_idx" ON "ClientPurchase"("assetId");

-- CreateIndex
CREATE INDEX "ClientPurchaseLine_purchaseId_idx" ON "ClientPurchaseLine"("purchaseId");

-- CreateIndex
CREATE INDEX "ClientPurchaseLine_lineKey_idx" ON "ClientPurchaseLine"("lineKey");

-- CreateIndex
CREATE UNIQUE INDEX "ClientPurchasePayment_clientMutationId_key" ON "ClientPurchasePayment"("clientMutationId");

-- CreateIndex
CREATE INDEX "ClientPurchasePayment_purchaseId_idx" ON "ClientPurchasePayment"("purchaseId");

-- AddForeignKey
ALTER TABLE "EstimateRoom" ADD CONSTRAINT "EstimateRoom_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "EstimateVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientPurchase" ADD CONSTRAINT "ClientPurchase_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "Estimate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientPurchase" ADD CONSTRAINT "ClientPurchase_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientPurchaseLine" ADD CONSTRAINT "ClientPurchaseLine_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "ClientPurchase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientPurchasePayment" ADD CONSTRAINT "ClientPurchasePayment_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "ClientPurchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Take-off (الحصر) ──
-- A quantity measured from the rooms may be zero while drafting (this apartment has no balcony); a version with such
-- a line cannot leave its draft.
ALTER TABLE "EstimateLine" DROP CONSTRAINT estimate_line_qty_positive;
ALTER TABLE "EstimateLine" ADD CONSTRAINT estimate_line_qty_non_negative CHECK ("qty" >= 0);
ALTER TABLE "EstimateLine" ADD CONSTRAINT estimate_line_takeoff CHECK (
  "takeoffFactor" > 0 AND "clientMaterialsCost" >= 0
  AND ("basis" IS NULL OR btrim("basis") <> '') AND ("lineKey" IS NULL OR btrim("lineKey") <> ''));
-- one line per key in a version: the comparison of versions pairs lines by it
CREATE UNIQUE INDEX estimate_line_key_once ON "EstimateLine" ("versionId", "lineKey") WHERE "lineKey" IS NOT NULL;
ALTER TABLE "CatalogItem" ADD CONSTRAINT catalog_item_takeoff_factor CHECK ("takeoffFactor" > 0);
ALTER TABLE "EstimateVersion" ADD CONSTRAINT estimate_version_client_materials CHECK (
  "clientMaterialsTotal" >= 0 AND "waterproofUpstand" >= 0 AND "waterproofUpstand" <= 5);

ALTER TABLE "EstimateRoom" ADD CONSTRAINT estimate_room_values CHECK (
  btrim("nameAr") <> '' AND "count" BETWEEN 1 AND 500
  AND COALESCE("length", 0) >= 0 AND COALESCE("width", 0) >= 0 AND COALESCE("height", 0) >= 0
  AND COALESCE("tileHeight", 0) >= 0
  AND COALESCE("floorArea", 0) >= 0 AND COALESCE("perimeter", 0) >= 0 AND "ceilingDrop" >= 0
  AND "doorCount" >= 0 AND "doorWidth" >= 0 AND "doorHeight" >= 0
  AND "windowCount" >= 0 AND "windowWidth" >= 0 AND "windowHeight" >= 0
  AND "lightPoints" >= 0 AND "socketPoints" >= 0 AND "waterPoints" >= 0 AND "acUnits" >= 0);
-- frozen with its version, like the sections
CREATE TRIGGER estimate_room_sent_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "EstimateRoom"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_estimate_child_change();

CREATE OR REPLACE FUNCTION forbid_zero_estimate_lines() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "EstimateLine" l WHERE l."versionId" = NEW."id" AND l."qty" = 0) THEN
    RAISE EXCEPTION 'immutable: estimate version % has lines with no quantity; it stays a draft', NEW."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER estimate_version_no_zero_lines
  BEFORE UPDATE OF "status" ON "EstimateVersion"
  FOR EACH ROW WHEN (OLD."status" = 'DRAFT' AND NEW."status" <> 'DRAFT')
  EXECUTE FUNCTION forbid_zero_estimate_lines();

-- ── What the client buys himself ──
ALTER TABLE "ClientPurchase" ADD CONSTRAINT client_purchase_values CHECK (
  btrim("supplierName") <> '' AND "linesTotal" >= 0 AND "netTotal" >= 0
  AND ("state" <> 'NO_VALUE' OR "netTotal" = 0));
ALTER TABLE "ClientPurchaseLine" ADD CONSTRAINT client_purchase_line_values CHECK (
  btrim("descriptionAr") <> '' AND "qty" > 0 AND "unitPrice" >= 0 AND "amount" >= 0 AND "netAmount" >= 0);
ALTER TABLE "ClientPurchasePayment" ADD CONSTRAINT client_purchase_payment_amount CHECK ("amount" > 0);
