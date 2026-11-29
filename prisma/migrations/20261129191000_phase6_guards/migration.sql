-- CreateIndex
CREATE INDEX "ContractorWorkLog_estimateLineId_idx" ON "ContractorWorkLog"("estimateLineId");

-- CreateIndex
CREATE INDEX "MediaPublication_createdById_idx" ON "MediaPublication"("createdById");

-- CreateIndex
CREATE INDEX "Task_createdById_idx" ON "Task"("createdById");

-- CreateIndex
CREATE INDEX "TaskTemplate_assigneeId_idx" ON "TaskTemplate"("assigneeId");

-- CreateIndex
CREATE INDEX "TaskTemplate_createdById_idx" ON "TaskTemplate"("createdById");


-- ═════════════════════════════ phase6_guards (20261129191000) ═════════════════════════════
-- Schema review (phase 6): reviewed reports stay frozen against late links and races; evidence links are fixed once
-- set; contractor work logs and report sessions must match their sources; template project is fixed.


CREATE OR REPLACE FUNCTION guard_task() RETURNS trigger AS $$
DECLARE
  rs text;
  r RECORD;
  tp text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: task % cannot be deleted (cancel it)', OLD."id";
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" NOT IN ('TODO', 'IN_PROGRESS', 'DONE', 'BLOCKED') THEN
      RAISE EXCEPTION 'immutable: task % cannot be created %', NEW."id", NEW."status";
    END IF;
  ELSE
    -- the report row is locked FOR SHARE: a concurrent review (FOR UPDATE) waits, or this waits for it
    IF OLD."dailyReportId" IS NOT NULL THEN
      SELECT x."status"::text INTO rs FROM "DailyReport" x WHERE x."id" = OLD."dailyReportId" FOR SHARE;
      IF rs IN ('ACCEPTED', 'REJECTED') THEN
        RAISE EXCEPTION 'immutable: task % belongs to a reviewed report', OLD."id";
      END IF;
    END IF;
    IF OLD."status" = 'CANCELLED' THEN
      RAISE EXCEPTION 'immutable: task % is cancelled', OLD."id";
    END IF;
    IF NEW."id" <> OLD."id" OR NEW."createdAt" <> OLD."createdAt"
       OR NEW."projectId" <> OLD."projectId" OR NEW."createdById" <> OLD."createdById"
       OR NEW."templateId" IS DISTINCT FROM OLD."templateId" OR NEW."addedBySelf" <> OLD."addedBySelf"
       OR (OLD."clientMutationId" IS NOT NULL AND NEW."clientMutationId" IS DISTINCT FROM OLD."clientMutationId") THEN
      RAISE EXCEPTION 'immutable: task % : project, creator and origin are fixed', OLD."id";
    END IF;
    IF OLD."dailyReportId" IS NOT NULL AND NEW."dailyReportId" IS DISTINCT FROM OLD."dailyReportId" THEN
      RAISE EXCEPTION 'immutable: task % already belongs to a report', OLD."id";
    END IF;
  END IF;
  -- a new link (insert or first set) goes to an open report of the same site, person and day
  IF NEW."dailyReportId" IS NOT NULL AND (TG_OP = 'INSERT' OR OLD."dailyReportId" IS NULL) THEN
    SELECT x."status"::text AS status, x."projectId", x."authorId", x."workDate" INTO r
      FROM "DailyReport" x WHERE x."id" = NEW."dailyReportId" FOR SHARE;
    IF NOT FOUND OR r."projectId" <> NEW."projectId" OR r."authorId" <> NEW."assigneeId" OR r."workDate" <> NEW."workDate" THEN
      RAISE EXCEPTION 'immutable: task % : report of another site, person or day', NEW."id";
    END IF;
    IF r.status IN ('ACCEPTED', 'REJECTED') THEN
      RAISE EXCEPTION 'immutable: task % cannot join a reviewed report', NEW."id";
    END IF;
  END IF;
  IF NEW."templateId" IS NOT NULL AND TG_OP = 'INSERT' THEN
    SELECT tt."projectId" INTO tp FROM "TaskTemplate" tt WHERE tt."id" = NEW."templateId";
    IF tp IS DISTINCT FROM NEW."projectId" THEN
      RAISE EXCEPTION 'immutable: task % comes from a template of another site', NEW."id";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Templates: site and author fixed; never deleted (stop them instead).
CREATE OR REPLACE FUNCTION guard_task_template() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: task template % cannot be deleted (stop it)', OLD."id";
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."projectId" <> OLD."projectId" OR NEW."createdById" <> OLD."createdById"
     OR NEW."createdAt" <> OLD."createdAt" THEN
    RAISE EXCEPTION 'immutable: task template % : site and author are fixed', OLD."id";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER task_template_guard
  BEFORE UPDATE OR DELETE ON "TaskTemplate"
  FOR EACH ROW EXECUTE FUNCTION guard_task_template();

-- Daily reports: the session link belongs to the same person, site and day; id fixed.
CREATE OR REPLACE FUNCTION guard_daily_report() RETURNS trigger AS $$
DECLARE
  s RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: daily report % cannot be deleted', OLD."id";
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" NOT IN ('SUBMITTED', 'INCOMPLETE', 'MISSING') THEN
      RAISE EXCEPTION 'immutable: daily report % must be created submitted, incomplete or missing', NEW."id";
    END IF;
  ELSE
    IF OLD."status" IN ('ACCEPTED', 'REJECTED') THEN
      RAISE EXCEPTION 'immutable: daily report % is reviewed', OLD."id";
    END IF;
    IF NOT ((OLD."status" = 'MISSING' AND NEW."status" IN ('MISSING', 'SUBMITTED', 'INCOMPLETE', 'ACCEPTED'))
            OR (OLD."status" IN ('SUBMITTED', 'INCOMPLETE') AND NEW."status" IN ('SUBMITTED', 'INCOMPLETE', 'ACCEPTED', 'REJECTED'))) THEN
      RAISE EXCEPTION 'immutable: daily report % cannot move from % to %', OLD."id", OLD."status", NEW."status";
    END IF;
    IF NEW."id" <> OLD."id" OR NEW."projectId" <> OLD."projectId" OR NEW."authorId" <> OLD."authorId"
       OR NEW."workDate" <> OLD."workDate" OR NEW."createdAt" <> OLD."createdAt"
       OR (OLD."sessionId" IS NOT NULL AND NEW."sessionId" IS DISTINCT FROM OLD."sessionId")
       OR (OLD."clientMutationId" IS NOT NULL AND NEW."clientMutationId" IS DISTINCT FROM OLD."clientMutationId") THEN
      RAISE EXCEPTION 'immutable: daily report % : site, author and day are fixed', OLD."id";
    END IF;
  END IF;
  IF NEW."sessionId" IS NOT NULL AND (TG_OP = 'INSERT' OR OLD."sessionId" IS NULL) THEN
    SELECT a."userId", a."projectId", a."workDate" INTO s FROM "AttendanceSession" a WHERE a."id" = NEW."sessionId";
    IF NOT FOUND OR s."userId" <> NEW."authorId" OR s."projectId" <> NEW."projectId" OR s."workDate" <> NEW."workDate" THEN
      RAISE EXCEPTION 'immutable: daily report % : session of another person, site or day', NEW."id";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Contractor work logs: one row per DONE task of an accepted report, matching the task (insert-only already).
CREATE OR REPLACE FUNCTION guard_contractor_work_log_insert() RETURNS trigger AS $$
DECLARE
  t RECORD;
  v text;
BEGIN
  IF NEW."taskId" IS NOT NULL THEN
    SELECT k."projectId", k."contractorId", k."workDate", k."status"::text AS status, k."estimateLineId",
           r."status"::text AS report_status
      INTO t
      FROM "Task" k LEFT JOIN "DailyReport" r ON r."id" = k."dailyReportId"
      WHERE k."id" = NEW."taskId";
    IF NOT FOUND OR t."projectId" <> NEW."projectId" OR t."contractorId" IS DISTINCT FROM NEW."contractorId"
       OR t."workDate" <> NEW."workDate" OR t.status <> 'DONE' OR t.report_status IS DISTINCT FROM 'ACCEPTED'
       OR t."estimateLineId" IS DISTINCT FROM NEW."estimateLineId" THEN
      RAISE EXCEPTION 'immutable: work log must match a done task of an accepted report (task %)', NEW."taskId";
    END IF;
  END IF;
  IF NEW."estimateLineId" IS NOT NULL THEN
    SELECT p."acceptedVersionId" INTO v FROM "Project" p WHERE p."id" = NEW."projectId";
    IF NOT EXISTS (SELECT 1 FROM "EstimateLine" l WHERE l."id" = NEW."estimateLineId" AND l."versionId" = v) THEN
      RAISE EXCEPTION 'immutable: work log line % is not in the project''s accepted estimate', NEW."estimateLineId";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER contractor_work_log_insert_guard
  BEFORE INSERT ON "ContractorWorkLog"
  FOR EACH ROW EXECUTE FUNCTION guard_contractor_work_log_insert();

-- Media: evidence links fixed once set (phase 5 links included) and inside the asset's project; nothing joins a
-- reviewed report; a publication link changes only by re-publishing.
CREATE OR REPLACE FUNCTION guard_media_asset() RETURNS trigger AS $$
DECLARE
  pid text;
  rs text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable: media % cannot be deleted (hide it)', OLD."id";
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."id" <> OLD."id" OR NEW."kind" <> OLD."kind" OR NEW."storageKey" <> OLD."storageKey"
       OR NEW."uploadedById" <> OLD."uploadedById"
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
       OR (OLD."stockMovementId" IS NOT NULL AND NEW."stockMovementId" IS DISTINCT FROM OLD."stockMovementId")
       OR (OLD."attendanceSessionId" IS NOT NULL AND NEW."attendanceSessionId" IS DISTINCT FROM OLD."attendanceSessionId")
       OR (OLD."pingId" IS NOT NULL AND NEW."pingId" IS DISTINCT FROM OLD."pingId")
       OR (OLD."morningStatusId" IS NOT NULL AND NEW."morningStatusId" IS DISTINCT FROM OLD."morningStatusId")
       OR (OLD."messageId" IS NOT NULL AND NEW."messageId" IS DISTINCT FROM OLD."messageId")
       OR (OLD."siteVisitId" IS NOT NULL AND NEW."siteVisitId" IS DISTINCT FROM OLD."siteVisitId") THEN
      RAISE EXCEPTION 'immutable: media % is already linked', OLD."id";
    END IF;
    IF OLD."publicationId" IS NOT NULL AND NEW."publicationId" IS DISTINCT FROM OLD."publicationId"
       AND NOT (NEW."publicationId" IS NOT NULL AND OLD."visibility" <> 'CLIENT_APPROVED' AND NEW."visibility" = 'CLIENT_APPROVED') THEN
      RAISE EXCEPTION 'immutable: media % : the publication changes only by publishing again', OLD."id";
    END IF;
  END IF;
  IF NEW."taskId" IS NOT NULL AND (TG_OP = 'INSERT' OR OLD."taskId" IS NULL) THEN
    SELECT t."projectId", r."status"::text INTO pid, rs
      FROM "Task" t LEFT JOIN "DailyReport" r ON r."id" = t."dailyReportId" WHERE t."id" = NEW."taskId";
    IF pid IS DISTINCT FROM NEW."projectId" THEN
      RAISE EXCEPTION 'immutable: media % and task % are on different sites', NEW."id", NEW."taskId";
    END IF;
    IF rs IN ('ACCEPTED', 'REJECTED') THEN
      RAISE EXCEPTION 'immutable: media % cannot join a task of a reviewed report', NEW."id";
    END IF;
  END IF;
  IF NEW."dailyReportId" IS NOT NULL AND (TG_OP = 'INSERT' OR OLD."dailyReportId" IS NULL) THEN
    SELECT r."projectId", r."status"::text INTO pid, rs FROM "DailyReport" r WHERE r."id" = NEW."dailyReportId";
    IF pid IS DISTINCT FROM NEW."projectId" THEN
      RAISE EXCEPTION 'immutable: media % and report % are on different sites', NEW."id", NEW."dailyReportId";
    END IF;
    IF rs IN ('ACCEPTED', 'REJECTED') THEN
      RAISE EXCEPTION 'immutable: media % cannot join a reviewed report', NEW."id";
    END IF;
  END IF;
  IF NEW."attendanceSessionId" IS NOT NULL AND (TG_OP = 'INSERT' OR OLD."attendanceSessionId" IS NULL) THEN
    SELECT a."projectId" INTO pid FROM "AttendanceSession" a WHERE a."id" = NEW."attendanceSessionId";
    IF pid IS DISTINCT FROM NEW."projectId" THEN
      RAISE EXCEPTION 'immutable: media % and session % are on different sites', NEW."id", NEW."attendanceSessionId";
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
