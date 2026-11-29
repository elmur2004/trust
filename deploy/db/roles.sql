-- Production application role (phase 9; docs/runbook.md "First deploy"). Run once as the owner role (POSTGRES_USER,
-- which also runs every migration, so the default privileges below cover later tables) after the first
-- `prisma migrate deploy`, with the password set as a psql variable:
--   psql -v app_pw="'...'" -f deploy/db/roles.sql trust
-- POSTGRES_USER (trust_owner) owns the tables and runs migrations (MIGRATE_DATABASE_URL) and backups (it needs
-- --globals-only and CREATEDB for the weekly verify).
-- trust_app (DATABASE_URL of web + worker) reads and writes rows only: it cannot alter tables, disable triggers or
-- drop anything, so the DB guards cannot be switched off by the application. The pg-boss schema is its own.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'trust_app') THEN CREATE ROLE trust_app LOGIN; END IF;
END $$;
ALTER ROLE trust_app PASSWORD :app_pw;

-- DML on every table and sequence of the public schema, nothing else
GRANT CONNECT ON DATABASE :"DBNAME" TO trust_app; -- the database psql is connected to
GRANT USAGE ON SCHEMA public TO trust_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO trust_app;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO trust_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO trust_app;
-- tables created by later migrations (run as the owner) get the same grants
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO trust_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO trust_app;
-- the audit trail is append-only for the application even if a trigger were ever dropped
REVOKE UPDATE, DELETE ON "AuditLog" FROM trust_app;
-- the migration history and the backup records are not the application's to write (the worker only reads
-- "BackupRun" for the overdue-backup alert; the backup container writes it as the owner)
REVOKE ALL ON "_prisma_migrations" FROM trust_app;
REVOKE INSERT, UPDATE, DELETE ON "BackupRun" FROM trust_app;
-- the job queue lives in its own schema, owned by the application (pg-boss creates and migrates it)
CREATE SCHEMA IF NOT EXISTS pgboss AUTHORIZATION trust_app;

-- runaway statements and forgotten transactions never hold locks for long (web requests); the worker raises its own
-- limit per connection for long jobs (docker-compose.prod.yml: DATABASE_URL options)
ALTER ROLE trust_app SET statement_timeout = '15s';
ALTER ROLE trust_app SET idle_in_transaction_session_timeout = '60s';
