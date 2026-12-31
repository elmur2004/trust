-- CreateEnum
CREATE TYPE "OpeningKind" AS ENUM ('DOOR', 'WINDOW', 'OPENING');

-- AlterTable
ALTER TABLE "ContractorAssignment" ADD COLUMN     "retentionPct" DECIMAL(6,3) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "EstimateLine" ADD COLUMN     "measureSheetId" TEXT,
ADD COLUMN     "takeoffRoomNames" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "EstimateRoom" ADD COLUMN     "floors" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "level" TEXT,
ADD COLUMN     "wallExtra" DECIMAL(14,3) NOT NULL DEFAULT 0,
ADD COLUMN     "waterproofHeight" DECIMAL(14,3);

-- CreateTable
CREATE TABLE "EstimateRoomOpening" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "kind" "OpeningKind" NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "width" DECIMAL(14,3) NOT NULL,
    "height" DECIMAL(14,3) NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "EstimateRoomOpening_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstimateMeasureSheet" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "unitCode" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "EstimateMeasureSheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstimateMeasureRow" (
    "id" TEXT NOT NULL,
    "sheetId" TEXT NOT NULL,
    "place" TEXT,
    "label" TEXT,
    "deduct" BOOLEAN NOT NULL DEFAULT false,
    "count" DECIMAL(14,3),
    "length" DECIMAL(14,3),
    "width" DECIMAL(14,3),
    "height" DECIMAL(14,3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "EstimateMeasureRow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstimatePhoto" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "sectionId" TEXT,
    "assetId" TEXT NOT NULL,
    "captionAr" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "EstimatePhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EstimateRoomOpening_roomId_idx" ON "EstimateRoomOpening"("roomId");

-- CreateIndex
CREATE INDEX "EstimateMeasureSheet_versionId_idx" ON "EstimateMeasureSheet"("versionId");

-- CreateIndex
CREATE UNIQUE INDEX "EstimateMeasureSheet_id_versionId_key" ON "EstimateMeasureSheet"("id", "versionId");

-- CreateIndex
CREATE INDEX "EstimateMeasureRow_sheetId_idx" ON "EstimateMeasureRow"("sheetId");

-- CreateIndex
CREATE INDEX "EstimatePhoto_versionId_idx" ON "EstimatePhoto"("versionId");

-- CreateIndex
CREATE INDEX "EstimatePhoto_sectionId_idx" ON "EstimatePhoto"("sectionId");

-- CreateIndex
CREATE INDEX "EstimatePhoto_assetId_idx" ON "EstimatePhoto"("assetId");

-- CreateIndex
CREATE INDEX "EstimateLine_measureSheetId_versionId_idx" ON "EstimateLine"("measureSheetId", "versionId");

-- CreateIndex
CREATE UNIQUE INDEX "EstimateSection_id_versionId_key" ON "EstimateSection"("id", "versionId");

-- AddForeignKey
ALTER TABLE "EstimateRoomOpening" ADD CONSTRAINT "EstimateRoomOpening_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "EstimateRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateMeasureSheet" ADD CONSTRAINT "EstimateMeasureSheet_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "EstimateVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateMeasureRow" ADD CONSTRAINT "EstimateMeasureRow_sheetId_fkey" FOREIGN KEY ("sheetId") REFERENCES "EstimateMeasureSheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimatePhoto" ADD CONSTRAINT "EstimatePhoto_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "EstimateVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimatePhoto" ADD CONSTRAINT "EstimatePhoto_sectionId_versionId_fkey" FOREIGN KEY ("sectionId", "versionId") REFERENCES "EstimateSection"("id", "versionId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimatePhoto" ADD CONSTRAINT "EstimatePhoto_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateLine" ADD CONSTRAINT "EstimateLine_measureSheetId_versionId_fkey" FOREIGN KEY ("measureSheetId", "versionId") REFERENCES "EstimateMeasureSheet"("id", "versionId") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- ── Measure sheets (كشوف الحصر) ──
-- a line is measured from a sheet exactly when it names one; a catalog item can't: a sheet belongs to one version
ALTER TABLE "EstimateLine" ADD CONSTRAINT estimate_line_measure_sheet CHECK (
  ("takeoffMeasure" IS NOT DISTINCT FROM 'SHEET') = ("measureSheetId" IS NOT NULL));
ALTER TABLE "CatalogItem" ADD CONSTRAINT catalog_item_measure CHECK ("takeoffMeasure" IS DISTINCT FROM 'SHEET');
ALTER TABLE "EstimateMeasureSheet" ADD CONSTRAINT estimate_measure_sheet_values CHECK (
  btrim("nameAr") <> '' AND btrim("unitCode") <> '');
ALTER TABLE "EstimateMeasureRow" ADD CONSTRAINT estimate_measure_row_values CHECK (
  COALESCE("count", "length", "width", "height") IS NOT NULL
  AND COALESCE("count", 0) >= 0 AND COALESCE("length", 0) >= 0
  AND COALESCE("width", 0) >= 0 AND COALESCE("height", 0) >= 0
  AND ("place" IS NULL OR btrim("place") <> '') AND ("label" IS NULL OR btrim("label") <> ''));
ALTER TABLE "EstimateRoomOpening" ADD CONSTRAINT estimate_room_opening_values CHECK (
  "count" BETWEEN 1 AND 999 AND "width" > 0 AND "height" > 0);
ALTER TABLE "EstimateRoom" ADD CONSTRAINT estimate_room_more CHECK (
  ("level" IS NULL OR btrim("level") <> '') AND "floors" BETWEEN 1 AND 99
  AND COALESCE("waterproofHeight", 0) BETWEEN 0 AND 5);

-- ── Pictures printed in the estimate ──
CREATE UNIQUE INDEX estimate_photo_one_cover ON "EstimatePhoto" ("versionId") WHERE "sectionId" IS NULL;
ALTER TABLE "EstimatePhoto" ADD CONSTRAINT estimate_photo_caption CHECK (
  "captionAr" IS NULL OR btrim("captionAr") <> '');

-- frozen with their version, like the sections
CREATE TRIGGER estimate_measure_sheet_sent_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "EstimateMeasureSheet"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_estimate_child_change();
CREATE TRIGGER estimate_photo_sent_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "EstimatePhoto"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_estimate_child_change();

-- EstimateMeasureRow: never moves to another sheet; frozen with the version of its sheet.
CREATE OR REPLACE FUNCTION forbid_sent_estimate_measure_row_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."sheetId" IS DISTINCT FROM OLD."sheetId" THEN
    RAISE EXCEPTION 'immutable: measure row % cannot move to another sheet', OLD."id";
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM assert_estimate_version_editable((SELECT s."versionId" FROM "EstimateMeasureSheet" s WHERE s."id" = OLD."sheetId"));
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM assert_estimate_version_editable((SELECT s."versionId" FROM "EstimateMeasureSheet" s WHERE s."id" = NEW."sheetId"));
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER estimate_measure_row_sent_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "EstimateMeasureRow"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_estimate_measure_row_change();

-- EstimateRoomOpening: never moves to another room; frozen with the version of its room.
CREATE OR REPLACE FUNCTION forbid_sent_estimate_room_opening_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."roomId" IS DISTINCT FROM OLD."roomId" THEN
    RAISE EXCEPTION 'immutable: room opening % cannot move to another room', OLD."id";
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM assert_estimate_version_editable((SELECT r."versionId" FROM "EstimateRoom" r WHERE r."id" = OLD."roomId"));
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM assert_estimate_version_editable((SELECT r."versionId" FROM "EstimateRoom" r WHERE r."id" = NEW."roomId"));
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER estimate_room_opening_sent_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "EstimateRoomOpening"
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_estimate_room_opening_change();

-- ── What is held back from a contractor until hand-over ──
ALTER TABLE "ContractorAssignment" ADD CONSTRAINT contractor_assignment_retention CHECK (
  "retentionPct" >= 0 AND "retentionPct" <= 100);
