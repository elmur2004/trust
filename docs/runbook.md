# TRUST platform: operations runbook

The production stack runs on one Contabo VPS with Docker Compose: `docker-compose.prod.yml` (nginx, web, worker,
db, backup), `deploy/nginx/trust.conf`, `deploy/db/roles.sql`, `deploy/backup/*`. Every compose command below
runs from `/srv/trust/app` and starts with:

```bash
alias dc='docker compose --env-file .env.production -f docker-compose.prod.yml'
```

## 1. Server, once

1. Ubuntu LTS. Create a non-root `deploy` user with SSH keys and turn off SSH password login. Run
   `ufw allow 22,80,443/tcp && ufw enable`, turn on unattended upgrades, and set the timezone to UTC (the app
   handles Cairo time itself).
2. Install Docker Engine and the compose plugin, then add `deploy` to the `docker` group.
3. Directories. The web and worker containers run as the `node` user (uid 1000):
   ```bash
   sudo mkdir -p /srv/trust/{app,data/media,data/pg,backups}
   sudo chown -R 1000:1000 /srv/trust/data/media
   ```
4. Put the repository files `/srv/trust/app` needs in place: `docker-compose.prod.yml`, `deploy/` and
   `.env.production` (copied from `.env.production.example`, `chmod 600`). Generate every secret fresh. Store
   `RESTIC_PASSWORD` outside the server too, because without it the offsite backups cannot be read.
5. TLS: run certbot (webroot `/var/www/certbot`) for the domain and `www`, with auto-renew through the systemd
   timer, and reload nginx after each renewal (`dc exec nginx nginx -s reload`). HTTPS is mandatory: the camera
   and geolocation only work on secure origins.

## 2. First deploy

```bash
dc pull
dc up -d db                                   # owner role = POSTGRES_USER
dc --profile deploy run --rm migrate          # migrations as the owner (MIGRATE_DATABASE_URL)
# application role: DML only, cannot alter tables, disable triggers or delete audit rows
dc exec -T db psql -U trust_owner -d trust -v ON_ERROR_STOP=1 -v app_pw="'<app password from DATABASE_URL>'" \
  -f - < deploy/db/roles.sql
# reference data + the first owner account (one-time password printed once, changed at first sign-in)
dc run --rm -e OWNER_USERNAME=<latin username> -e OWNER_NAME="<الاسم>" -e OWNER_PHONE=<01xxxxxxxxx> \
  worker node dist/worker/bootstrap.mjs
dc up -d
curl -fsS https://<domain>/api/health         # {"ok":true,"db":"ok","workerAgeSec":<60}
```

Then the owner signs in and:

- changes the one-time password;
- saves the payroll policy (Payroll → Policy). Payroll runs refuse with `POLICY_MISSING` until it is saved;
- fills in Settings → Company (name, address, tax number for PDFs), Estimates, Attendance, Finance and the
  calendar (holidays, work schedules);
- creates the staff accounts (Users) and employee files (HR).

Never run `pnpm db:seed` in production. It holds demo users and passwords, and it refuses unless
`SEED_ALLOW_PROD=1`.

## 3. Deploys

CI builds the three Dockerfile targets, `web` → `trust-platform`, `worker` → `trust-platform-worker` and
`migrate` → `trust-platform-migrate`, and tags them with the git SHA under `IMAGE_PREFIX`.

```bash
sed -i 's/^TAG=.*/TAG="<sha>"/' .env.production
dc pull
dc --profile deploy run --rm migrate          # forward-only; never edit an applied migration
dc up -d                                      # web restarts after its health check; worker drains jobs (30 s)
dc ps                                         # web + worker "healthy"
curl -fsS https://<domain>/api/health
```

**Rollback:** set `TAG` back to the previous SHA, then `dc pull && dc up -d`. Migrations are additive, so the
previous image still runs on the newer schema. If a migration itself must be undone, write a new migration;
never use `migrate reset` or `db push`.

An image from before `20261223101000_completion` is the exception once its features were used: it can't read a cancelled
project or quotation, and it would pay a voided salary row. Check first; if any count is not 0, fix forward instead:

```sql
SELECT (SELECT count(*) FROM "Project" WHERE "status" = 'CANCELLED') AS projects,
       (SELECT count(*) FROM "Quotation" WHERE "status" = 'CANCELLED') AS quotations,
       (SELECT count(*) FROM "SalaryHistory" WHERE "voidedAt" IS NOT NULL) AS salaries;
```

## 4. Health and logs

- `/api/health` checks that the DB is reachable and reports the worker heartbeat age (`workerAgeSec` should stay
  under 120). Point the uptime monitor at it.
- Container health checks:
  - web polls `/api/health`;
  - worker checks `/tmp/trust-worker-alive`, which the every-minute heartbeat job touches. If that file goes
    stale, the queue is stuck or the DB is unreachable.
- Logs: `dc logs -f --since 1h web worker`. Docker's json-file driver rotates them at 10 MB × 5 files per
  container. Postgres logs every statement slower than 1 s.
- Disk: alert at 80 % (`df -h /srv`). The largest consumers are `/srv/trust/data/media` and `/srv/trust/backups`
  (local dumps are kept 3 days).

## 5. Backups

The `backup` container runs two jobs. Both record a row in `"BackupRun"`. Every day at 09:00 Cairo, the worker's
`backup.verify` job notifies the owner when the last good nightly run is older than 26 h, or the last good verify
is older than 8 days.

| When (UTC)                  | Script      | What it does                                                                                                                                                                                                        |
| --------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01:00 daily (≈ 03:00 Cairo) | `backup.sh` | Takes `pg_dump -Fc` and a manifest (row count per table, every trigger by name) from one snapshot, plus a globals dump, then restic-backs-up `/backups` and `/data/media` offsite. Retention: 30 daily, 12 monthly. |
| 02:00 Friday                | `verify.sh` | Restores the latest offsite dump into the scratch DB `trust_verify`, compares the manifest with the restored copy, runs `deploy/backup/sanity.sql` (ledger identities) and drops the copy.                          |

To run a job by hand, use `dc exec backup /usr/local/bin/backup.sh` or `dc exec backup /usr/local/bin/verify.sh`.
To check the results:

```sql
SELECT "kind", "startedAt", "finishedAt", "ok", "bytes", "detail" FROM "BackupRun" ORDER BY "startedAt" DESC LIMIT 10;
```

The RPO is at most 24 h of data (nightly dump). Anything entered after the last dump must be re-entered.

## 6. Full restore (server lost or DB corrupted)

1. Build a new server (§1), then run `dc up -d db`. Do not start web or worker yet.
2. Fetch the latest snapshot into `/srv/trust/backups/restore`. The backup container mounts `/backups` and needs
   the restic variables from `.env.production`.
   ```bash
   dc run --rm backup restic restore latest --tag nightly --target /backups/restore
   ls /srv/trust/backups/restore/backups/      # trust-<stamp>.dump, globals-<stamp>.sql, manifest-<stamp>.txt
   ```
3. Restore the roles first, then the database **with its owners**. Do not use `--no-owner`: the pg-boss tables
   belong to `trust_app`. The `trust_owner already exists` error from the globals file is expected.
   ```bash
   R=/srv/trust/backups/restore/backups
   dc exec -T db psql -U trust_owner -d postgres < $R/globals-<stamp>.sql
   dc exec -T db psql -U trust_owner -d postgres -c 'DROP DATABASE IF EXISTS trust' -c 'CREATE DATABASE trust OWNER trust_owner'
   dc exec -T db pg_restore -U trust_owner -d trust --exit-on-error < $R/trust-<stamp>.dump
   ```
   The globals file restores `trust_app` with its old password. If `.env.production` holds a new one, run
   `ALTER ROLE trust_app PASSWORD '…'`.
4. `dc --profile deploy run --rm migrate`. This is a no-op when the image matches the dump.
5. Restore the media into the restore folder, then copy it into place:
   ```bash
   dc run --rm backup restic restore latest --tag nightly --target /backups/restore --include /data/media
   sudo rsync -a /srv/trust/backups/restore/data/media/ /srv/trust/data/media/
   sudo chown -R 1000:1000 /srv/trust/data/media
   ```
6. Check the copy:
   `dc exec -T db psql -U trust_owner -d trust -tA -f - < deploy/backup/sanity.sql`. Every line must end in `|0`.
7. Run `dc up -d` and check `/api/health`. Tell the office which time the data is from (the dump stamp). Delete
   `/srv/trust/backups/restore` afterwards.

**Restore drill** (any machine with Postgres client tools; runs against a copy, never the source):
`PGHOST=… PGPORT=… PGUSER=… PGPASSWORD=… bash scripts/backup/restore-drill.sh <database>` (defaults: the local dev
cluster on :5433, database `trust`). It dumps, restores into `<database>_restore_drill`, compares the manifest (row
count per table and every trigger by name, `deploy/backup/manifest.sql`), runs the sanity checks and drops the
copy. The last run took 8 s on the demo data.

## 7. Load and performance checks

- **Dashboard queries**:
  1. Create a separate `trust_perf` DB, `migrate deploy`, then `pnpm db:seed`.
  2. Run `scripts/perf/seed-scale.ts` (30 projects, 50 users, a year of costs/invoices/attendance, 50 k audit
     rows).
  3. Run `scripts/perf/dashboard-queries.ts`. It fails when a p95 reaches 300 ms.
- **HTTP load**: `BASE_URL=https://staging… CONCURRENCY=50 DURATION=120 node scripts/perf/load.mjs`, run from a
  second machine against staging (the demo seed). It signs in each role once, then hammers the busiest screens.
  The pass condition is 0 errors, with p95 recorded in `docs/STATUS.md`. Raise `AUTH_SIGNIN_MAX` on staging
  only.

## 8. Web push (VAPID)

Generate the keys once with `node -e "import('web-push').then(w=>console.log(w.generateVAPIDKeys()))"` and put
them in `.env.production`. Changing the keys invalidates every browser subscription, and users have to allow
notifications again. The `notifications.push` job runs every minute and the `notifications.prune` job runs daily
at 03:30.

## 9. Security notes

- Only nginx publishes ports. Postgres is reachable only on the compose network.
- nginx rate limits:
  - sign-in: 10/min per IP, burst 10;
  - everything else: 20 r/s, burst 80.
- The app adds its own sign-in limit (`AUTH_SIGNIN_MAX`).
- Security headers (CSP, HSTS, frame deny, permissions policy) are set in `next.config.ts` and nginx.
- What the server itself calls outside: the browsers' push services, and OpenStreetMap for the address search on the
  project map. Only the typed address is sent. `GEOCODER_URL=off` switches the search off (pasting a map link or
  coordinates keeps working), or name your own Nominatim server. Map tiles are loaded by the browser.
- `src/modules/attendance/egypt-ranges.ts` lists the internet addresses registered to Egypt (the soft "foreign network"
  flag at check-in). Refresh it about once a year: `node scripts/ops/egypt-ranges.mjs`, then commit.
- The app role cannot change the schema. Triggers guard the ledgers, frozen payroll months and the append-only
  audit log, so a compromised app process cannot rewrite history.

## 10. Dokploy (alternative to §1–3)

`docker-compose.dokploy.yml` runs the whole stack as one Dokploy Compose service, built from this repo (no registry,
no nginx: Traefik terminates TLS, and the app streams PDFs itself with `MEDIA_ACCEL=0`).

1. On your machine: `node scripts/ops/dokploy-env.mjs <domain> [owner-email]`. It prints the Environment block with
   fresh secrets. Run it **once**: new values on a live system break the DB login, the sessions and the push
   subscriptions. Keep `RESTIC_PASSWORD` outside the server.
2. Dokploy → Create Service → **Compose** → GitHub, this repo, branch `main`, Compose Path
   `./docker-compose.dokploy.yml`. Paste the block into **Environment** and edit the `OWNER_*` lines.
3. **Domains** → service `web`, port `3000`, HTTPS on, Let's Encrypt (the DNS A record must point at the server).
4. **Deploy**. Each deploy runs `db` → `migrate` (owner) → `db-roles` (`deploy/db/roles.sql`, idempotent) → `web` +
   `worker`. On the first start the worker creates the reference data and the owner, and its log prints the
   one-time password once. Then follow the owner checklist in §2.
5. `https://<domain>/api/health` → `"ok":true`, `workerAgeSec` < 120.

Data lives in the named volumes `pgdata`, `media` and `backups`. Offsite backups start once `RESTIC_REPOSITORY`
and the `AWS_*` keys are filled in and the service is redeployed. Until then the owner gets the daily
"backup overdue" notification. Rollback: redeploy the previous commit from Dokploy's Deployments tab.
