-- AlterTable
ALTER TABLE "DailyReport" ADD COLUMN     "clientNote" TEXT,
ADD COLUMN     "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "isLate" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "MediaAsset" ADD COLUMN     "publicationId" TEXT,
ADD COLUMN     "purgedAt" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "addedBySelf" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "clientVisible" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "startedAt" TIMESTAMPTZ(6),
ADD COLUMN     "templateId" TEXT;

-- AlterTable
ALTER TABLE "TaskTemplate" ADD COLUMN     "assigneeId" TEXT,
ADD COLUMN     "clientLabel" TEXT,
ADD COLUMN     "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "createdById" TEXT NOT NULL,
ADD COLUMN     "endsOn" DATE,
ADD COLUMN     "priority" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN     "projectId" TEXT NOT NULL,
ADD COLUMN     "startsOn" DATE NOT NULL,
ALTER COLUMN "recurrence" SET NOT NULL;

-- CreateTable
CREATE TABLE "MediaPublication" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "caption" TEXT,
    "messageId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MediaPublication_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MediaPublication_messageId_key" ON "MediaPublication"("messageId");

-- CreateIndex
CREATE INDEX "MediaPublication_projectId_createdAt_idx" ON "MediaPublication"("projectId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ContractorWorkLog_taskId_key" ON "ContractorWorkLog"("taskId");

-- CreateIndex
CREATE INDEX "DailyReport_authorId_workDate_idx" ON "DailyReport"("authorId", "workDate");

-- CreateIndex
CREATE INDEX "DailyReport_reviewedById_idx" ON "DailyReport"("reviewedById");

-- CreateIndex
CREATE INDEX "MediaAsset_publicationId_idx" ON "MediaAsset"("publicationId");

-- CreateIndex
CREATE INDEX "Task_templateId_idx" ON "Task"("templateId");

-- CreateIndex
CREATE INDEX "Task_contractorId_idx" ON "Task"("contractorId");

-- CreateIndex
CREATE INDEX "TaskTemplate_projectId_isActive_idx" ON "TaskTemplate"("projectId", "isActive");

-- AddForeignKey
ALTER TABLE "ContractorWorkLog" ADD CONSTRAINT "ContractorWorkLog_estimateLineId_fkey" FOREIGN KEY ("estimateLineId") REFERENCES "EstimateLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractorWorkLog" ADD CONSTRAINT "ContractorWorkLog_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplate" ADD CONSTRAINT "TaskTemplate_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplate" ADD CONSTRAINT "TaskTemplate_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplate" ADD CONSTRAINT "TaskTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "Contractor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "TaskTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyReport" ADD CONSTRAINT "DailyReport_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyReport" ADD CONSTRAINT "DailyReport_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_publicationId_fkey" FOREIGN KEY ("publicationId") REFERENCES "MediaPublication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaPublication" ADD CONSTRAINT "MediaPublication_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaPublication" ADD CONSTRAINT "MediaPublication_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaPublication" ADD CONSTRAINT "MediaPublication_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ═════════════════════════════ phase6_tasks_reports_media (20261129190000) ═════════════════════════════
-- Tasks: one per template/assignee/day; state and quantities consistent; frozen once their report is reviewed.
CREATE UNIQUE INDEX task_template_day ON "Task" ("templateId", "assigneeId", "workDate") WHERE "templateId" IS NOT NULL;
ALTER TABLE "Task" ADD CONSTRAINT task_title CHECK (btrim("title") <> '');
ALTER TABLE "Task" ADD CONSTRAINT task_priority CHECK ("priority" BETWEEN 1 AND 3);
ALTER TABLE "Task" ADD CONSTRAINT task_blocked_reason
  CHECK ("status" <> 'BLOCKED' OR NULLIF(btrim("blockedReason"), '') IS NOT NULL);
ALTER TABLE "Task" ADD CONSTRAINT task_done_at CHECK (("status" = 'DONE') = ("completedAt" IS NOT NULL));
ALTER TABLE "Task" ADD CONSTRAINT task_qty
  CHECK (("expectedQty" IS NULL OR "expectedQty" >= 0) AND ("doneQty" IS NULL OR "doneQty" >= 0));

ALTER TABLE "TaskTemplate" ADD CONSTRAINT task_template_recurrence
  CHECK ("recurrence" ~ '^(DAILY|WEEKLY:[0-6](,[0-6])*)$');
ALTER TABLE "TaskTemplate" ADD CONSTRAINT task_template_period CHECK ("endsOn" IS NULL OR "endsOn" >= "startsOn");
ALTER TABLE "TaskTemplate" ADD CONSTRAINT task_template_title CHECK (btrim("title") <> '');
ALTER TABLE "TaskTemplate" ADD CONSTRAINT task_template_priority CHECK ("priority" BETWEEN 1 AND 3);

CREATE OR REPLACE FUNCTION guard_task() RETURNS trigger AS $$
DECLARE
  rs text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: task % cannot be deleted (cancel it)', OLD."id";
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" NOT IN ('TODO', 'IN_PROGRESS', 'DONE', 'BLOCKED') THEN
      RAISE EXCEPTION 'immutable: task % cannot be created %', NEW."id", NEW."status";
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."dailyReportId" IS NOT NULL THEN
    SELECT r."status"::text INTO rs FROM "DailyReport" r WHERE r."id" = OLD."dailyReportId";
    IF rs IN ('ACCEPTED', 'REJECTED') THEN
      RAISE EXCEPTION 'immutable: task % belongs to a reviewed report', OLD."id";
    END IF;
  END IF;
  IF OLD."status" = 'CANCELLED' THEN
    RAISE EXCEPTION 'immutable: task % is cancelled', OLD."id";
  END IF;
  IF NEW."projectId" <> OLD."projectId" OR NEW."createdById" <> OLD."createdById"
     OR NEW."templateId" IS DISTINCT FROM OLD."templateId" OR NEW."addedBySelf" <> OLD."addedBySelf"
     OR (OLD."clientMutationId" IS NOT NULL AND NEW."clientMutationId" IS DISTINCT FROM OLD."clientMutationId") THEN
    RAISE EXCEPTION 'immutable: task % : project, creator and origin are fixed', OLD."id";
  END IF;
  IF OLD."dailyReportId" IS NOT NULL AND NEW."dailyReportId" IS DISTINCT FROM OLD."dailyReportId" THEN
    RAISE EXCEPTION 'immutable: task % already belongs to a report', OLD."id";
  END IF;
  IF NEW."dailyReportId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "DailyReport" r WHERE r."id" = NEW."dailyReportId" AND r."projectId" = NEW."projectId"
         AND r."authorId" = NEW."assigneeId" AND r."workDate" = NEW."workDate") THEN
    RAISE EXCEPTION 'immutable: task % : report of another site, person or day', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER task_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "Task"
  FOR EACH ROW EXECUTE FUNCTION guard_task();

-- Daily reports: state machine, review provenance, frozen once reviewed, frozen inside locked payroll runs.
ALTER TABLE "DailyReport" ADD CONSTRAINT daily_report_flags CHECK ("flags" IS NOT NULL);
ALTER TABLE "DailyReport" ADD CONSTRAINT daily_report_incomplete_reason
  CHECK ("status" <> 'INCOMPLETE' OR NULLIF(btrim("incompleteReason"), '') IS NOT NULL);
ALTER TABLE "DailyReport" ADD CONSTRAINT daily_report_rejected_comment
  CHECK ("status" <> 'REJECTED' OR NULLIF(btrim("reviewComment"), '') IS NOT NULL);
ALTER TABLE "DailyReport" ADD CONSTRAINT daily_report_reviewed
  CHECK (("status" IN ('ACCEPTED', 'REJECTED')) = ("reviewedById" IS NOT NULL AND "reviewedAt" IS NOT NULL));
ALTER TABLE "DailyReport" ADD CONSTRAINT daily_report_reviewer_not_author
  CHECK ("reviewedById" IS NULL OR "reviewedById" <> "authorId");
ALTER TABLE "DailyReport" ADD CONSTRAINT daily_report_submitted
  CHECK (("status" NOT IN ('SUBMITTED', 'INCOMPLETE') OR "submittedAt" IS NOT NULL)
         AND ("status" <> 'MISSING' OR "submittedAt" IS NULL));
ALTER TABLE "DailyReport" ADD CONSTRAINT daily_report_workers CHECK ("workersCount" IS NULL OR "workersCount" >= 0);

CREATE OR REPLACE FUNCTION guard_daily_report() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: daily report % cannot be deleted', OLD."id";
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" NOT IN ('SUBMITTED', 'INCOMPLETE', 'MISSING') THEN
      RAISE EXCEPTION 'immutable: daily report % must be created submitted, incomplete or missing', NEW."id";
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."status" IN ('ACCEPTED', 'REJECTED') THEN
    RAISE EXCEPTION 'immutable: daily report % is reviewed', OLD."id";
  END IF;
  IF NOT ((OLD."status" = 'MISSING' AND NEW."status" IN ('MISSING', 'SUBMITTED', 'INCOMPLETE', 'ACCEPTED'))
          OR (OLD."status" IN ('SUBMITTED', 'INCOMPLETE') AND NEW."status" IN ('SUBMITTED', 'INCOMPLETE', 'ACCEPTED', 'REJECTED'))) THEN
    RAISE EXCEPTION 'immutable: daily report % cannot move from % to %', OLD."id", OLD."status", NEW."status";
  END IF;
  IF NEW."projectId" <> OLD."projectId" OR NEW."authorId" <> OLD."authorId" OR NEW."workDate" <> OLD."workDate"
     OR NEW."createdAt" <> OLD."createdAt"
     OR (OLD."sessionId" IS NOT NULL AND NEW."sessionId" IS DISTINCT FROM OLD."sessionId")
     OR (OLD."clientMutationId" IS NOT NULL AND NEW."clientMutationId" IS DISTINCT FROM OLD."clientMutationId") THEN
    RAISE EXCEPTION 'immutable: daily report % : site, author and day are fixed', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER daily_report_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "DailyReport"
  FOR EACH ROW EXECUTE FUNCTION guard_daily_report();
CREATE TRIGGER daily_report_payroll_lock
  BEFORE INSERT OR UPDATE OR DELETE ON "DailyReport"
  FOR EACH ROW EXECUTE FUNCTION guard_attendance_payroll_lock();

-- Contractor work logs are evidence for contractor payments: insert-only.
CREATE OR REPLACE FUNCTION guard_contractor_work_log() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'immutable: contractor work log % is insert-only', OLD."id";
END $$ LANGUAGE plpgsql;
CREATE TRIGGER contractor_work_log_guard
  BEFORE UPDATE OR DELETE ON "ContractorWorkLog"
  FOR EACH ROW EXECUTE FUNCTION guard_contractor_work_log();
ALTER TABLE "ContractorWorkLog" ADD CONSTRAINT contractor_work_log_qty
  CHECK (("qtyDone" IS NULL OR "qtyDone" >= 0) AND ("workers" IS NULL OR "workers" >= 0));

-- Media: what a client may ever see, retention, and links that stay inside one project.
ALTER TABLE "MediaAsset" ADD CONSTRAINT media_client_approved
  CHECK ("visibility" <> 'CLIENT_APPROVED'
         OR ("kind" = 'PHOTO' AND "projectId" IS NOT NULL AND "approvedById" IS NOT NULL AND "approvedAt" IS NOT NULL
             AND "publicationId" IS NOT NULL AND "purgedAt" IS NULL));
ALTER TABLE "MediaAsset" ADD CONSTRAINT media_purge_selfie CHECK ("purgedAt" IS NULL OR "kind" = 'SELFIE');

CREATE OR REPLACE FUNCTION guard_media_asset() RETURNS trigger AS $$
DECLARE
  pid text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: media % cannot be deleted (hide it)', OLD."id";
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."kind" <> OLD."kind" OR NEW."storageKey" <> OLD."storageKey" OR NEW."uploadedById" <> OLD."uploadedById"
       OR NEW."mime" <> OLD."mime" OR NEW."sizeBytes" <> OLD."sizeBytes" OR NEW."createdAt" <> OLD."createdAt"
       OR NEW."pHash" IS DISTINCT FROM OLD."pHash" OR NEW."sha256" IS DISTINCT FROM OLD."sha256"
       OR NEW."takenAt" IS DISTINCT FROM OLD."takenAt" OR NEW."lat" IS DISTINCT FROM OLD."lat"
       OR NEW."lng" IS DISTINCT FROM OLD."lng"
       OR (OLD."thumbKey" IS NOT NULL AND NEW."thumbKey" IS DISTINCT FROM OLD."thumbKey")
       OR (OLD."watermarkKey" IS NOT NULL AND NEW."watermarkKey" IS DISTINCT FROM OLD."watermarkKey")
       OR (OLD."projectId" IS NOT NULL AND NEW."projectId" IS DISTINCT FROM OLD."projectId")
       OR (OLD."clientMutationId" IS NOT NULL AND NEW."clientMutationId" IS DISTINCT FROM OLD."clientMutationId")
       OR (OLD."purgedAt" IS NOT NULL AND NEW."purgedAt" IS DISTINCT FROM OLD."purgedAt") THEN
      RAISE EXCEPTION 'immutable: media % : file, capture data and owner are fixed', OLD."id";
    END IF;
    IF (OLD."taskId" IS NOT NULL AND NEW."taskId" IS DISTINCT FROM OLD."taskId")
       OR (OLD."dailyReportId" IS NOT NULL AND NEW."dailyReportId" IS DISTINCT FROM OLD."dailyReportId")
       OR (OLD."stockMovementId" IS NOT NULL AND NEW."stockMovementId" IS DISTINCT FROM OLD."stockMovementId") THEN
      RAISE EXCEPTION 'immutable: media % is already linked', OLD."id";
    END IF;
  END IF;
  IF NEW."taskId" IS NOT NULL THEN
    SELECT t."projectId" INTO pid FROM "Task" t WHERE t."id" = NEW."taskId";
    IF pid IS DISTINCT FROM NEW."projectId" THEN
      RAISE EXCEPTION 'immutable: media % and task % are on different sites', NEW."id", NEW."taskId";
    END IF;
  END IF;
  IF NEW."dailyReportId" IS NOT NULL THEN
    SELECT r."projectId" INTO pid FROM "DailyReport" r WHERE r."id" = NEW."dailyReportId";
    IF pid IS DISTINCT FROM NEW."projectId" THEN
      RAISE EXCEPTION 'immutable: media % and report % are on different sites', NEW."id", NEW."dailyReportId";
    END IF;
  END IF;
  IF NEW."publicationId" IS NOT NULL THEN
    SELECT p."projectId" INTO pid FROM "MediaPublication" p WHERE p."id" = NEW."publicationId";
    IF pid IS DISTINCT FROM NEW."projectId" THEN
      RAISE EXCEPTION 'immutable: media % published on another site', NEW."id";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER media_asset_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "MediaAsset"
  FOR EACH ROW EXECUTE FUNCTION guard_media_asset();

-- Publications are a record of what was shown to the client: only the chat card link is set later.
CREATE OR REPLACE FUNCTION guard_media_publication() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: publication % cannot be deleted', OLD."id";
  END IF;
  IF (to_jsonb(NEW) - 'messageId') <> (to_jsonb(OLD) - 'messageId')
     OR (OLD."messageId" IS NOT NULL AND NEW."messageId" IS DISTINCT FROM OLD."messageId") THEN
    RAISE EXCEPTION 'immutable: publication % is fixed', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER media_publication_guard
  BEFORE UPDATE OR DELETE ON "MediaPublication"
  FOR EACH ROW EXECUTE FUNCTION guard_media_publication();
