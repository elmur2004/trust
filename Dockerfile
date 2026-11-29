# Multi-stage build. Targets:
#   web     — Next standalone server (default target)
#   worker  — bundled pg-boss worker (dist/worker/index.mjs) + prod node_modules + Chromium for PDFs
#   migrate — runs `prisma migrate deploy` (Prisma CLI is a devDependency)
FROM node:22-bookworm-slim AS base
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml .npmrc ./
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm db:generate && pnpm build && pnpm worker:build

FROM base AS prod-deps
COPY package.json pnpm-lock.yaml .npmrc ./
RUN pnpm install --frozen-lockfile --prod

FROM deps AS migrate
COPY prisma ./prisma
COPY prisma.config.ts ./
CMD ["pnpm", "prisma", "migrate", "deploy"]

FROM node:22-bookworm-slim AS worker
WORKDIR /app
ENV NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=/ms-playwright WORKER_ALIVE_FILE=/tmp/trust-worker-alive
# Arabic fonts + Chromium for Playwright PDF rendering (version matches playwright-core in package.json).
# Installed as root into a shared path, then the process runs as the unprivileged `node` user.
RUN apt-get update && apt-get install -y --no-install-recommends fonts-noto-core fonts-noto-ui-core \
  && npx -y playwright@1.65.1 install --with-deps chromium && rm -rf /var/lib/apt/lists/* \
  && chmod -R a+rX /ms-playwright
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
# PDFs embed the Arabic fonts and the TRUST mark from public/ (src/pdf/fonts.ts reads them at render time)
COPY --from=build --chown=node:node /app/public/fonts ./public/fonts
COPY --from=build --chown=node:node /app/public/brand ./public/brand
COPY --chown=node:node package.json ./
USER node
# the heartbeat job touches the file every minute; a stuck queue or a dead DB connection stops it
HEALTHCHECK --interval=60s --timeout=5s --start-period=120s CMD find /tmp/trust-worker-alive -mmin -3 | grep -q .
CMD ["node", "--enable-source-maps", "dist/worker/index.mjs"]

FROM node:22-bookworm-slim AS web
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
