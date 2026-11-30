#!/usr/bin/env bash
# Nightly (01:00 UTC ≈ 03:00 Cairo): DB dump + roles + a manifest (row counts and triggers) + media to the offsite
# restic repo. Every run is recorded in "BackupRun" (the worker's backup.verify job alerts the owner when the last
# good backup is older than 26 h). Any failure exits non-zero and is recorded as ok = false.
set -euo pipefail
STAMP=$(date -u +%Y%m%d-%H%M)
SHARE=/usr/local/share/trust
export PGPASSWORD="$POSTGRES_PASSWORD"
PSQL=(psql -h db -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -tAq) # -q: no "INSERT 0 1" status line in captured ids
RUN_ID=$("${PSQL[@]}" -c "INSERT INTO \"BackupRun\" (\"id\", \"kind\") VALUES ('bk_' || md5(random()::text), 'NIGHTLY') RETURNING \"id\"")
# the message goes in as a psql variable (quoted by psql), never spliced into the SQL text
fail() {
  echo "UPDATE \"BackupRun\" SET \"finishedAt\" = now(), \"ok\" = false, \"detail\" = jsonb_build_object('error', :'msg') WHERE \"id\" = :'run'" \
    | "${PSQL[@]}" -v msg="$1" -v run="$RUN_ID" || true
  exit 1
}
trap 'fail "backup step failed (line $LINENO)"' ERR

# The dump and the manifest read the same exported snapshot, so writes made while the dump runs cannot make the
# weekly verify (which compares a restored copy with the manifest) fail. The exporting transaction stays open in a
# coprocess until both are done.
coproc SNAPSHOT { psql -h db -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -tAq; }
echo "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT pg_export_snapshot();" >&"${SNAPSHOT[1]}"
read -r -t 30 SNAP <&"${SNAPSHOT[0]}"
SNAP=${SNAP%$'\r'}
[[ -n "$SNAP" ]] || fail "could not export a snapshot"
pg_dump -h db -U "$POSTGRES_USER" -Fc --snapshot="$SNAP" "$POSTGRES_DB" > "/backups/trust-$STAMP.dump"
printf '%s\n' "\\o /backups/manifest-$STAMP.txt" "\\i $SHARE/manifest.sql" "\\o" "COMMIT;" "\\q" >&"${SNAPSHOT[1]}"
wait "$SNAPSHOT_PID"
[[ -s "/backups/manifest-$STAMP.txt" ]] || fail "empty manifest"
pg_dumpall -h db -U "$POSTGRES_USER" --globals-only > "/backups/globals-$STAMP.sql"

restic snapshots >/dev/null 2>&1 || restic init
restic backup /backups /data/media --tag nightly
restic forget --keep-daily 30 --keep-monthly 12 --prune
find /backups -name 'trust-*.dump' -mtime +3 -delete
find /backups -name 'globals-*.sql' -mtime +3 -delete
find /backups -name 'manifest-*.txt' -mtime +3 -delete

BYTES=$(stat -c %s "/backups/trust-$STAMP.dump")
echo "UPDATE \"BackupRun\" SET \"finishedAt\" = now(), \"ok\" = true, \"bytes\" = :bytes,
      \"detail\" = jsonb_build_object('stamp', :'stamp') WHERE \"id\" = :'run'" \
  | "${PSQL[@]}" -v bytes="$BYTES" -v stamp="$STAMP" -v run="$RUN_ID"
