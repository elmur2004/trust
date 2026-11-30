// Prints the Environment block for the Dokploy compose deploy (docker-compose.dokploy.yml) with fresh secrets.
//   node scripts/ops/dokploy-env.mjs trust.example.com [owner-email]
// Paste the output into Dokploy → the compose service → Environment, then edit the OWNER_* lines.
// Run it ONCE: new values on a live system break the DB login (passwords), sessions (auth secret) and push
// subscriptions (VAPID). Keep a copy of RESTIC_PASSWORD outside the server: without it the backups cannot be read.
import { createECDH, randomBytes } from "node:crypto";

const [arg, email] = process.argv.slice(2);
if (!arg) {
  console.error("usage: node scripts/ops/dokploy-env.mjs <domain> [owner-email]");
  process.exit(2);
}
const appUrl = (/^https?:\/\//.test(arg) ? arg : `https://${arg}`).replace(/\/+$/, "");
const host = new URL(appUrl).hostname;

// base64url only: safe inside postgres URLs, psql quoting and .env files
const secret = (bytes = 32) => randomBytes(bytes).toString("base64url");

// VAPID = a P-256 key pair, the same encoding as web-push's generateVAPIDKeys()
const ecdh = createECDH("prime256v1");
ecdh.generateKeys();
const pad = (buf, len) => (buf.length < len ? Buffer.concat([Buffer.alloc(len - buf.length), buf]) : buf);
const vapidPublic = pad(ecdh.getPublicKey(), 65).toString("base64url");
const vapidPrivate = pad(ecdh.getPrivateKey(), 32).toString("base64url");

console.log(`APP_URL=${appUrl}
POSTGRES_PASSWORD=${secret(24)}
APP_DB_PASSWORD=${secret(24)}
BETTER_AUTH_SECRET=${secret(32)}
VAPID_PUBLIC_KEY=${vapidPublic}
VAPID_PRIVATE_KEY=${vapidPrivate}
VAPID_SUBJECT=mailto:${email || `admin@${host}`}
# first owner account (latin username, Arabic name, optional mobile 01xxxxxxxxx); its one-time password is
# printed once in the worker log
OWNER_USERNAME=owner
OWNER_NAME="مدير النظام"
OWNER_PHONE=
# offsite backups (restic on S3-compatible storage), optional: fill in later and redeploy
RESTIC_REPOSITORY=
RESTIC_PASSWORD=${secret(32)}
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=`);
