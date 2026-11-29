---
name: deploy-contabo
description: How to deploy and operate the TRUST platform on the Contabo VPS with Docker Compose — first-time server setup, TLS, deploys, migrations, backups and restore drill. Use for deployment, server, backup or environment questions.
disable-model-invocation: true
---

First-time server (Ubuntu LTS): create a non-root deploy user with SSH keys, disable password SSH, `ufw allow 22,80,443`, install Docker + compose plugin, enable unattended upgrades, set timezone UTC (the app handles Cairo), create `/srv/trust/{data/media,data/pg,backups}`.

Files: `docker-compose.prod.yml` (nginx, web, worker, db, backup), `deploy/nginx/trust.conf` (TLS, HTTP/2, gzip, `client_max_body_size 25m`, internal location `/protected-media/` aliasing `/data/media/`), `.env.production` on the server only.

TLS: certbot (webroot) for the domain + `www`, auto-renew via cron/systemd timer; HTTPS is mandatory (camera + geolocation require it).

Deploy (CI or manual): build the three Dockerfile targets (`web` → `trust-platform`, `worker` → `trust-platform-worker`, `migrate` → `trust-platform-migrate`) → push to GHCR → on server `docker compose pull && docker compose --profile deploy run --rm migrate && docker compose up -d` → health check `/api/health` → rollback by re-tagging the previous image.

Backups (`backup` container): nightly 03:00 Cairo `pg_dump -Fc` → restic repo on offsite S3-compatible storage (Backblaze/Wasabi/Contabo Object Storage), plus restic of `/data/media`; retention 30 daily, 12 monthly. Weekly job restores the latest dump into a scratch DB and runs a row-count sanity query; alert on failure.

Monitoring: container health checks, disk usage alert at 80%, uptime check on `/api/health`, error logging (pino JSON logs, optionally Sentry).
