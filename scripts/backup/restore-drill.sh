#!/usr/bin/env bash
# Restore drill (phase 9 DoD "restore from backup"): dump the database, restore it into a scratch database, compare
# every table's row count and every trigger with the source, run deploy/backup/sanity.sql (ledger identities), then drop the copy.
# Exits non-zero on any difference. Local: `bash scripts/backup/restore-drill.sh` (the dev cluster on :5433).
# Production runs the same checks weekly from the offsite copy: deploy/backup/verify.sh.
set -euo pipefail
cd "$(dirname "$0")/../.."

PGBIN="${PGBIN:-}"
if [[ -z "$PGBIN" ]]; then
  for d in "/c/Program Files/PostgreSQL/17/bin" "/usr/lib/postgresql/17/bin" "/opt/homebrew/opt/postgresql@17/bin" "/usr/bin"; do
    [[ -x "$d/pg_dump" || -x "$d/pg_dump.exe" ]] && PGBIN="$d" && break
  done
fi
[[ -n "$PGBIN" ]] || { echo "PostgreSQL client binaries not found; set PGBIN"; exit 2; }

HOST="${PGHOST:-localhost}"; PORT="${PGPORT:-5433}"; USER_="${PGUSER:-trust}"
export PGPASSWORD="${PGPASSWORD:-trust}"
SRC="${1:-trust}"
DRILL="${SRC}_restore_drill"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"; "$PGBIN/dropdb" -h "$HOST" -p "$PORT" -U "$USER_" --if-exists "$DRILL" >/dev/null 2>&1 || true' EXIT

# per-table row counts and every trigger by name (deploy/backup/manifest.sql, the same file production uses)
counts() { "$PGBIN/psql" -h "$HOST" -p "$PORT" -U "$USER_" -d "$1" -v ON_ERROR_STOP=1 -tA -f deploy/backup/manifest.sql; }

echo "1/5 dump $SRC"
START=$(date +%s)
"$PGBIN/pg_dump" -h "$HOST" -p "$PORT" -U "$USER_" -Fc -f "$WORK/drill.dump" "$SRC"
counts "$SRC" > "$WORK/source.txt"
echo "    $(du -h "$WORK/drill.dump" | cut -f1), $(grep -c '^table|' "$WORK/source.txt") tables, $(grep -c '^trigger|' "$WORK/source.txt") triggers"

echo "2/5 restore into $DRILL"
"$PGBIN/dropdb" -h "$HOST" -p "$PORT" -U "$USER_" --if-exists "$DRILL"
"$PGBIN/createdb" -h "$HOST" -p "$PORT" -U "$USER_" "$DRILL"
"$PGBIN/pg_restore" -h "$HOST" -p "$PORT" -U "$USER_" -d "$DRILL" --no-owner --exit-on-error "$WORK/drill.dump"

echo "3/5 compare row counts and triggers"
counts "$DRILL" > "$WORK/restored.txt"
if ! diff -q "$WORK/source.txt" "$WORK/restored.txt" >/dev/null; then
  echo "FAIL: row counts or triggers differ"; diff "$WORK/source.txt" "$WORK/restored.txt" | head -20; exit 1
fi

echo "4/5 ledger sanity checks"
"$PGBIN/psql" -h "$HOST" -p "$PORT" -U "$USER_" -d "$DRILL" -tA -f deploy/backup/sanity.sql > "$WORK/sanity.txt"
cat "$WORK/sanity.txt" | sed 's/^/    /'
if grep -qv '|0$' "$WORK/sanity.txt"; then echo "FAIL: a sanity check found violations"; exit 1; fi

echo "5/5 drop $DRILL"
echo "OK: restore drill passed in $(( $(date +%s) - START )) s"
