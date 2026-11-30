#!/usr/bin/env bash
# Weekly restore verification (Friday 02:00 UTC): restore the latest offsite dump into a scratch database, compare
# its manifest (row counts and triggers) with the one taken at dump time, run sanity.sql (ledger identities), drop
# the copy, record "BackupRun".
set -euo pipefail
SHARE=/usr/local/share/trust
export PGPASSWORD="$POSTGRES_PASSWORD"
PSQL=(psql -h db -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -tAq) # -q: no "INSERT 0 1" status line in captured ids
RUN_ID=$("${PSQL[@]}" -c "INSERT INTO \"BackupRun\" (\"id\", \"kind\") VALUES ('vf_' || md5(random()::text), 'VERIFY') RETURNING \"id\"")
WORK=$(mktemp -d)
cleanup() { dropdb -h db -U "$POSTGRES_USER" --if-exists trust_verify >/dev/null 2>&1 || true; rm -rf "$WORK"; }
fail() {
  echo "UPDATE \"BackupRun\" SET \"finishedAt\" = now(), \"ok\" = false, \"detail\" = jsonb_build_object('error', :'msg') WHERE \"id\" = :'run'" \
    | "${PSQL[@]}" -v msg="$1" -v run="$RUN_ID" || true
  cleanup
  exit 1
}
trap 'fail "verify step failed (line $LINENO)"' ERR

restic restore latest --tag nightly --target "$WORK" --include /backups
DUMP=$(ls -1t "$WORK"/backups/trust-*.dump | head -1)
STAMP=$(basename "$DUMP" .dump | sed 's/^trust-//')
MANIFEST="$WORK/backups/manifest-$STAMP.txt"
[[ -s "$MANIFEST" ]] || fail "the dump $STAMP has no manifest"

dropdb -h db -U "$POSTGRES_USER" --if-exists trust_verify
createdb -h db -U "$POSTGRES_USER" trust_verify
pg_restore -h db -U "$POSTGRES_USER" -d trust_verify --no-owner --exit-on-error "$DUMP"
psql -h db -U "$POSTGRES_USER" -d trust_verify -v ON_ERROR_STOP=1 -tA -f "$SHARE/manifest.sql" > "$WORK/restored.txt"
if ! diff -q "$MANIFEST" "$WORK/restored.txt" >/dev/null; then
  fail "manifest differs: $(diff "$MANIFEST" "$WORK/restored.txt" | head -5 | tr '\n' ' ')"
fi
psql -h db -U "$POSTGRES_USER" -d trust_verify -tA -f "$SHARE/sanity.sql" > "$WORK/sanity.txt"
if grep -qv '|0$' "$WORK/sanity.txt"; then fail "sanity: $(grep -v '|0$' "$WORK/sanity.txt" | tr '\n' ' ')"; fi

echo "UPDATE \"BackupRun\" SET \"finishedAt\" = now(), \"ok\" = true, \"detail\" = jsonb_build_object('stamp', :'stamp') WHERE \"id\" = :'run'" \
  | "${PSQL[@]}" -v stamp="$STAMP" -v run="$RUN_ID"
cleanup
