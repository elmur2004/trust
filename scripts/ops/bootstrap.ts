/**
 * First production start (docs/runbook.md "First deploy"): reference data (prisma/seed-core.ts) and the first
 * OWNER account, with a one-time password printed once (must be changed at first sign-in). No demo data.
 * Idempotent: the reference data only upserts; no account is created when an owner already exists.
 * Bundled into the worker image as dist/worker/bootstrap.mjs:
 *   docker compose --env-file .env.production -f docker-compose.prod.yml run --rm \
 *     -e OWNER_USERNAME=amr -e OWNER_NAME="م. عمرو الشريف" -e OWNER_PHONE=010… worker node dist/worker/bootstrap.mjs
 * Locally: OWNER_USERNAME=… OWNER_NAME=… npx tsx --conditions=react-server scripts/ops/bootstrap.ts
 */
import "dotenv/config";
import { seedCore } from "../../prisma/seed-core";
import { audit } from "@/lib/audit";
import { USERNAME_PATTERN } from "@/lib/auth/constants";
import { normalizeEgyptPhone } from "@/lib/auth/phone";
import { db } from "@/lib/db";
import { generateOneTimePassword, hashSecret, insertUser } from "@/modules/users/core";

async function main() {
  await seedCore(db);
  console.log("[bootstrap] reference data: ok");

  const owner = await db.user.findFirst({ where: { role: "OWNER" }, select: { username: true } });
  if (owner) {
    console.log(`[bootstrap] an owner account exists (${owner.username}); nothing else to do`);
    return;
  }
  const username = (process.env.OWNER_USERNAME ?? "").trim().toLowerCase();
  const name = (process.env.OWNER_NAME ?? "").trim();
  const rawPhone = (process.env.OWNER_PHONE ?? "").trim();
  const phone = rawPhone ? normalizeEgyptPhone(rawPhone) : null;
  if (!USERNAME_PATTERN.test(username) || name.length < 2 || (rawPhone && !phone)) {
    console.error(
      "[bootstrap] set OWNER_USERNAME (latin, starts with a letter), OWNER_NAME and optionally OWNER_PHONE (01xxxxxxxxx)",
    );
    process.exitCode = 2;
    return;
  }
  const password = generateOneTimePassword();
  const passwordHash = await hashSecret(password);
  const office = await db.workSchedule.findFirst({ where: { name: "دوام المكتب" }, select: { id: true } });
  const created = await db.$transaction(async (tx) => {
    // two runs at once never create two owners: serialise, then check again inside the transaction
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('bootstrap-owner'))`;
    if (await tx.user.count({ where: { role: "OWNER" } })) return false;
    const id = await insertUser(tx, { name, username, phone, role: "OWNER", passwordHash, mustChangePassword: true });
    // same numbering as employees/service.createEmployee (EMP-0001 on an empty database)
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('employee-code'))`;
    const codes = await tx.employee.findMany({ where: { code: { startsWith: "EMP-" } }, select: { code: true } });
    const next = codes.reduce((m, c) => Math.max(m, Number(c.code.slice(4)) || 0), 0) + 1;
    await tx.employee.create({
      data: {
        userId: id,
        code: `EMP-${String(next).padStart(4, "0")}`,
        fullName: name,
        phone,
        hireDate: new Date(),
        scheduleId: office?.id ?? null,
      },
    });
    await audit(tx, {
      actorId: null,
      action: "user.bootstrap",
      entityType: "User",
      entityId: id,
      after: { username, role: "OWNER" },
    });
    return true;
  });
  if (!created) {
    console.log("[bootstrap] another run created the owner account first; nothing else to do");
    return;
  }
  console.log(`[bootstrap] owner account created: ${username}`);
  console.log(`[bootstrap] one-time password (shown once, change it at first sign-in): ${password}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
