-- Phase 9 review fixes (schema-guardian): partial indexes for the push and prune jobs, a consistency CHECK on the
-- backup log. Small tables in production at this point; plain CREATE INDEX is fine.

-- notifications.push every minute: unsent rows of the last 6 hours
CREATE INDEX notification_unpushed ON "Notification" ("createdAt") WHERE "pushedAt" IS NULL;
-- notifications.prune daily: read rows older than 180 days
CREATE INDEX notification_read_at ON "Notification" ("readAt") WHERE "readAt" IS NOT NULL;

-- a run is finished exactly when its outcome is known; it never ends before it starts; sizes are not negative
ALTER TABLE "BackupRun" ADD CONSTRAINT backup_run_finished CHECK (
  ("ok" IS NULL) = ("finishedAt" IS NULL)
  AND ("finishedAt" IS NULL OR "finishedAt" >= "startedAt")
  AND ("bytes" IS NULL OR "bytes" >= 0)
);
