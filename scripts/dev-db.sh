#!/usr/bin/env bash
# Local dev PostgreSQL 17 cluster without Docker (Windows Git Bash / macOS / Linux).
# Uses the installed PostgreSQL binaries, keeps data in ./.data/pg, listens on localhost:5433.
# Usage: scripts/dev-db.sh init|start|stop|status
set -euo pipefail
cd "$(dirname "$0")/.."

PGBIN="${PGBIN:-}"
if [[ -z "$PGBIN" ]]; then
  for d in "/c/Program Files/PostgreSQL/17/bin" "/usr/lib/postgresql/17/bin" "/opt/homebrew/opt/postgresql@17/bin"; do
    [[ -x "$d/pg_ctl" || -x "$d/pg_ctl.exe" ]] && PGBIN="$d" && break
  done
fi
[[ -n "$PGBIN" ]] || { echo "PostgreSQL 17 binaries not found; set PGBIN"; exit 1; }

DATA=".data/pg"
PORT="${DB_PORT:-5433}"
export PGPASSWORD=trust

case "${1:-status}" in
  init)
    mkdir -p .data
    pw="$(mktemp)"; printf 'trust' > "$pw"
    "$PGBIN/initdb" -D "$DATA" -U trust --pwfile="$pw" -A scram-sha-256 -E UTF8 --no-locale
    rm -f "$pw"
    printf "\nport = %s\nlisten_addresses = 'localhost'\ntimezone = 'UTC'\nlog_timezone = 'UTC'\nmax_connections = 200\n" "$PORT" >> "$DATA/postgresql.conf"
    "$0" start
    "$PGBIN/psql" -h localhost -p "$PORT" -U trust -d postgres -c "CREATE DATABASE trust;" -c "CREATE DATABASE trust_test;"
    ;;
  start)
    # Detach fully: pg_ctl's child keeps inherited pipes open otherwise.
    "$PGBIN/pg_ctl" -D "$DATA" -l .data/pg.log start >/dev/null 2>&1 </dev/null &
    for _ in $(seq 1 30); do "$PGBIN/pg_isready" -h localhost -p "$PORT" -q && break; sleep 1; done
    "$PGBIN/pg_isready" -h localhost -p "$PORT"
    ;;
  stop) "$PGBIN/pg_ctl" -D "$DATA" stop -m fast ;;
  status) "$PGBIN/pg_isready" -h localhost -p "$PORT" ;;
  *) echo "usage: $0 init|start|stop|status"; exit 1 ;;
esac
