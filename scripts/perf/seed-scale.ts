/**
 * Phase 9 perf seed (run against a separate database, never the dev one):
 *   createdb trust_perf && DATABASE_URL=…/trust_perf npx prisma migrate deploy && DATABASE_URL=…/trust_perf pnpm db:seed
 *   DATABASE_URL=…/trust_perf npx tsx --conditions=react-server scripts/perf/seed-scale.ts
 * Grows the demo seed to 30 active projects and ~50 users with a year of activity: cost entries, invoices and
 * payments through the real services, and bulk attendance days, morning statuses, notifications and audit rows.
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";
import type { Ctx } from "../../src/lib/auth/permissions";
import { addDays, todayCairo } from "../../src/lib/time";
import { hashSecret, insertUser } from "../../src/modules/users/core";
import { createManualInvoice, recordPayment } from "../../src/modules/finance/payments";
import { issueInvoice } from "../../src/modules/finance/service";

const url = process.env.DATABASE_URL ?? "";
// the database name itself, not a match anywhere in the URL (user, password, query)
if (!url || new URL(url).pathname !== "/trust_perf") {
  console.error("refusing to run: DATABASE_URL must point at a trust_perf database");
  process.exit(2);
}
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

async function main() {
  const acc = await db.user.findUniqueOrThrow({ where: { username: "ahmed.acc" } });
  const ctx: Ctx = { userId: acc.id, role: "ACCOUNTANT" };
  const region = await db.region.findFirstOrThrow();
  const today = todayCairo();
  const year = today.slice(0, 4);
  const hash = await hashSecret("Perf@2026");

  // users up to ~50 (site engineers and storekeepers), each with an employee file
  const have = await db.user.count();
  const sched = await db.workSchedule.findFirst({ where: { name: "دوام المواقع" } });
  for (let k = have; k < 50; k++) {
    const id = await db.$transaction((tx) =>
      insertUser(tx, {
        name: `م. مهندس ${k}`,
        username: `perf.eng${k}`,
        phone: null,
        role: k % 5 === 0 ? "STOREKEEPER" : "SITE_ENGINEER",
        passwordHash: hash,
        mustChangePassword: false,
      }),
    );
    await db.employee.create({
      data: {
        userId: id,
        code: `EMP-P${k}`,
        fullName: `م. مهندس ${k}`,
        hireDate: new Date("2025-01-01"),
        scheduleId: sched?.id,
      },
    });
  }

  // projects up to 30, each with a client and a store
  const count = await db.project.count();
  for (let k = count; k < 30; k++) {
    const client = await db.client.create({
      data: {
        code: `CL-P-${k}`,
        name: `عميل ${k}`,
        phone: `0100000${String(k).padStart(4, "0")}`,
        regionId: region.id,
      },
    });
    const p = await db.project.create({
      data: {
        code: `PRJ-P-${String(k).padStart(3, "0")}`,
        name: `مشروع ${k}`,
        clientId: client.id,
        regionId: region.id,
        status: "ACTIVE",
        startDate: new Date(`${year}-01-01`),
        plannedEndDate: new Date(`${Number(year) + 1}-06-30`),
        lat: "30.0",
        lng: "31.2",
        radiusM: 100,
      },
    });
    await db.store.create({ data: { kind: "SITE", name: `مخزن ${k}`, projectId: p.id } });
  }
  const projects = await db.project.findMany({ where: { status: "ACTIVE" }, select: { id: true, clientId: true } });
  console.log(`projects: ${projects.length}`);

  // a year of costs (bulk SQL: one entry per project per working day)
  await db.$executeRaw`
    INSERT INTO "ProjectCostEntry" ("id", "projectId", "source", "sourceId", "amount", "occurredAt", "note")
    SELECT 'pc_' || md5(random()::text || p."id" || d::text), p."id", 'STOCK', 'perf_' || md5(random()::text),
           round((500 + random() * 4500)::numeric, 2), d + time '10:00', 'perf'
    FROM "Project" p, generate_series(${new Date(`${year}-01-02`)}::date, ${new Date(addDays(today, -1))}::date, interval '1 day') d
    WHERE p."status" = 'ACTIVE' AND extract(dow FROM d) <> 5`;

  // invoices and payments through the services (monthly per project, this year)
  const months = Number(today.slice(5, 7));
  let n = 0;
  for (const p of projects)
    for (let m = 1; m < months; m++) {
      const inv = await createManualInvoice(ctx, {
        projectId: p.id,
        lines: [{ description: `دفعة شهر ${m}`, qty: "1", unitPrice: String(40_000 + ((m * 7919) % 20_000)) }],
      });
      const issue = `${year}-${String(m).padStart(2, "0")}-05`;
      await issueInvoice(ctx, { invoiceId: inv.invoiceId, issueDate: issue, dueDate: addDays(issue, 10) });
      if (m < months - 1)
        await recordPayment(ctx, {
          clientId: p.clientId,
          amount: String(30_000 + ((m * 104_729) % 15_000)),
          method: "BANK_TRANSFER",
          receivedAt: addDays(issue, 8),
          clientMutationId: randomUUID(),
        });
      n++;
    }
  console.log(`invoices: ${n}`);

  // attendance days, morning statuses, notifications, audit rows (bulk)
  await db.$executeRaw`
    INSERT INTO "AttendanceDay" ("id", "employeeId", "workDate", "status", "firstIn", "lastOut", "workedMinutes", "source")
    SELECT 'ad_' || md5(random()::text || e."id" || d::text), e."id", d, 'PRESENT', d + time '05:55', d + time '14:05', 480, 'FIELD'
    FROM "Employee" e, generate_series(${new Date(`${year}-01-02`)}::date, ${new Date(addDays(today, -1))}::date, interval '1 day') d
    WHERE extract(dow FROM d) <> 5
    ON CONFLICT DO NOTHING`;
  await db.$executeRaw`
    INSERT INTO "MorningStatus" ("id", "projectId", "workDate", "status", "postedById")
    SELECT 'ms_' || md5(random()::text || p."id" || d::text), p."id", d, 'RUNNING', ${acc.id}
    FROM "Project" p, generate_series(${new Date(`${year}-01-02`)}::date, ${new Date(addDays(today, -1))}::date, interval '1 day') d
    WHERE p."status" = 'ACTIVE' AND extract(dow FROM d) <> 5
    ON CONFLICT DO NOTHING`;
  await db.$executeRaw`
    INSERT INTO "Notification" ("id", "userId", "type", "title", "createdAt", "readAt", "pushedAt")
    SELECT 'nt_' || md5(random()::text || u."id" || g::text), u."id", 'task.assigned', 'تاسك جديد',
           now() - (g || ' hours')::interval, now(), now()
    FROM "user" u, generate_series(1, 200) g`;
  await db.$executeRaw`
    INSERT INTO "AuditLog" ("id", "actorId", "action", "entityType", "entityId", "at")
    SELECT 'al_' || md5(random()::text || g::text), ${acc.id}, 'stock.post', 'StockMovement', md5(g::text), now() - (g || ' minutes')::interval
    FROM generate_series(1, 50000) g`;
  const counts = await db.$queryRaw<{ t: string; n: number }[]>`
    SELECT 'ProjectCostEntry' t, count(*)::int n FROM "ProjectCostEntry" UNION ALL
    SELECT 'Invoice', count(*)::int FROM "Invoice" UNION ALL SELECT 'ClientPayment', count(*)::int FROM "ClientPayment" UNION ALL
    SELECT 'AttendanceDay', count(*)::int FROM "AttendanceDay" UNION ALL SELECT 'MorningStatus', count(*)::int FROM "MorningStatus" UNION ALL
    SELECT 'Notification', count(*)::int FROM "Notification" UNION ALL SELECT 'AuditLog', count(*)::int FROM "AuditLog"`;
  console.table(counts);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
