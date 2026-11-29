-- AlterTable
ALTER TABLE "EstimateLine" ADD COLUMN     "clientNote" TEXT;


-- A client-facing note is plain text; a blank one is stored as NULL.
ALTER TABLE "EstimateLine" ADD CONSTRAINT estimate_line_client_note CHECK ("clientNote" IS NULL OR btrim("clientNote") <> '');
