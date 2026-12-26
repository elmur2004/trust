/**
 * Idempotent, layered seed with realistic Arabic data. See .claude/skills/seed-and-fixtures.
 * Phase 0: seedCore (units, regions, settings, schedules, holidays) → seedUsers (one per role) → seedScopeDemo
 * (2 clients, 2 sites, stores, members). Later phases add seedCatalog, seedSales, seedProjects, seedFinance, seedPayroll.
 * Dev passwords only: refuses to run with NODE_ENV=production unless SEED_ALLOW_PROD=1.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import type { Role } from "../src/lib/auth/permissions";
import { hashSecret, insertUser } from "../src/modules/users/core";
import { seedCatalog } from "./seed-catalog";
import { seedCore } from "./seed-core";
import { seedCrm } from "./seed-crm";
import { seedEstimates } from "./seed-estimates";
import { seedFinance } from "./seed-finance";
import { seedPayroll } from "./seed-payroll";
import { seedAttendance } from "./seed-attendance";
import { seedBills } from "./seed-bills";
import { seedProjects } from "./seed-projects";
import { seedTasks } from "./seed-tasks";

if (process.env.NODE_ENV === "production" && process.env.SEED_ALLOW_PROD !== "1") {
  console.error("Refusing to seed demo users in production (set SEED_ALLOW_PROD=1 to override).");
  process.exit(1);
}

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
export const DEV_PASSWORD = process.env.SEED_PASSWORD ?? "Trust@2026";

interface SeedUser {
  username: string;
  name: string;
  role: Role;
  phone?: string;
  jobTitle?: string;
  mustChangePassword?: boolean;
}

const USERS: SeedUser[] = [
  { username: "amr", name: "م. عمرو الشريف", role: "OWNER", phone: "01001234567", jobTitle: "المدير العام" },
  {
    username: "mahmoud",
    name: "م. محمود عبد العزيز",
    role: "MANAGER",
    phone: "01112345678",
    jobTitle: "مدير المشروعات",
  },
  { username: "ahmed.acc", name: "أ. أحمد فتحي", role: "ACCOUNTANT", phone: "01223456789", jobTitle: "محاسب" },
  { username: "shaimaa", name: "م. شيماء علي", role: "SITE_ENGINEER", phone: "01012345678", jobTitle: "مهندسة موقع" },
  { username: "youssef", name: "م. يوسف إبراهيم", role: "SITE_ENGINEER", phone: "01512345678", jobTitle: "مهندس موقع" },
  {
    username: "hassan.store",
    name: "أ. حسن عبد الله",
    role: "STOREKEEPER",
    phone: "01098765432",
    jobTitle: "أمين مخزن",
  },
  { username: "nour", name: "م. نور حمدي", role: "DESIGNER", jobTitle: "مصممة ديكور" },
  { username: "karim.villa", name: "أ. كريم سامي", role: "CLIENT", phone: "01287654321" },
  { username: "mona.zag", name: "أ. منى فؤاد", role: "CLIENT", phone: "01198765432" },
  {
    username: "new.engineer",
    name: "م. عمر خالد",
    role: "SITE_ENGINEER",
    mustChangePassword: true,
    jobTitle: "مهندس موقع",
  },
];

async function seedUsers(): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  const passwordHash = await hashSecret(DEV_PASSWORD);
  const siteSchedule = await db.workSchedule.findFirst({ where: { name: "دوام المواقع" } });
  const officeSchedule = await db.workSchedule.findFirst({ where: { name: "دوام المكتب" } });
  let empNo = 0;

  for (const u of USERS) {
    const existing = await db.user.findUnique({ where: { username: u.username }, select: { id: true } });
    const id =
      existing?.id ??
      (await db.$transaction((tx) =>
        insertUser(tx, {
          name: u.name,
          username: u.username,
          phone: u.phone ?? null,
          role: u.role,
          passwordHash,
          mustChangePassword: u.mustChangePassword ?? false,
        }),
      ));
    ids.set(u.username, id);

    if (u.role !== "CLIENT") {
      empNo += 1;
      const code = `EMP-${String(empNo).padStart(4, "0")}`;
      const onSite = u.role === "SITE_ENGINEER" || u.role === "STOREKEEPER";
      await db.employee.upsert({
        where: { userId: id },
        update: {},
        create: {
          userId: id,
          code,
          fullName: u.name,
          jobTitle: u.jobTitle ?? null,
          phone: u.phone ?? null,
          hireDate: new Date("2025-01-01T00:00:00Z"),
          scheduleId: (onSite ? siteSchedule : officeSchedule)?.id ?? null,
        },
      });
    }
  }
  return ids;
}

async function seedScopeDemo(users: Map<string, string>) {
  const shorouk = await db.region.findUniqueOrThrow({ where: { nameAr: "الشروق" } });
  const zagazig = await db.region.findUniqueOrThrow({ where: { nameAr: "الزقازيق" } });

  const clients = [
    { code: "CL-2026-0001", name: "كريم سامي", phone: "01287654321", regionId: shorouk.id, portal: "karim.villa" },
    { code: "CL-2026-0002", name: "منى فؤاد", phone: "01198765432", regionId: zagazig.id, portal: "mona.zag" },
  ];
  const clientIds = new Map<string, string>();
  for (const c of clients) {
    const row = await db.client.upsert({
      where: { code: c.code },
      update: { portalUserId: users.get(c.portal) },
      create: {
        code: c.code,
        name: c.name,
        phone: c.phone,
        regionId: c.regionId,
        stage: "EXECUTION",
        source: "referral",
        portalUserId: users.get(c.portal),
      },
    });
    clientIds.set(c.code, row.id);
  }

  const projects = [
    {
      code: "PRJ-2026-0001",
      name: "فيلا الشروق — تشطيب كامل",
      client: "CL-2026-0001",
      regionId: shorouk.id,
      address: "الشروق، الحي التاسع، فيلا 14",
      lat: "30.1446210",
      lng: "31.6283710",
      members: [
        ["shaimaa", "SITE_ENGINEER"],
        ["karim.villa", "CLIENT"],
        ["mahmoud", "MANAGER"],
      ],
    },
    {
      code: "PRJ-2026-0002",
      name: "شقة الزقازيق — 150 م²",
      client: "CL-2026-0002",
      regionId: zagazig.id,
      address: "الزقازيق، حي الزهور، عمارة 7، الدور الرابع",
      lat: "30.5876500",
      lng: "31.5020400",
      members: [
        ["youssef", "SITE_ENGINEER"],
        ["mona.zag", "CLIENT"],
        ["mahmoud", "MANAGER"],
      ],
    },
  ] as const;

  for (const p of projects) {
    const project = await db.project.upsert({
      where: { code: p.code },
      update: {},
      create: {
        code: p.code,
        name: p.name,
        clientId: clientIds.get(p.client)!,
        regionId: p.regionId,
        address: p.address,
        lat: p.lat,
        lng: p.lng,
        radiusM: 100,
        status: "ACTIVE",
        startDate: new Date("2026-10-01T00:00:00Z"),
        plannedEndDate: new Date("2027-03-31T00:00:00Z"),
      },
    });
    await db.store.upsert({
      where: { projectId: project.id },
      update: {},
      create: { kind: "SITE", name: `مخزن ${p.name.split(" — ")[0]}`, projectId: project.id },
    });
    for (const [username, role] of p.members) {
      const userId = users.get(username)!;
      await db.projectMember.upsert({
        where: { projectId_userId: { projectId: project.id, userId } },
        update: {},
        create: { projectId: project.id, userId, role },
      });
    }
  }
}

async function main() {
  await seedCore(db);
  const users = await seedUsers();
  await seedScopeDemo(users);
  const catalog = await seedCatalog(db);
  console.log(
    `catalog: ${catalog.materials} materials, ${catalog.items} items, ${catalog.suppliers} suppliers, ${catalog.contractors} contractors`,
  );
  const crmSeed = await seedCrm(db);
  console.log(`crm: ${crmSeed.clients} clients created`);
  const estimates = await seedEstimates(db);
  console.log(`estimates: ${estimates.estimates} created`);
  const projectsSeed = await seedProjects(db);
  console.log(`projects: plan linked ${projectsSeed.linked ? "now" : "already/skip"}`);
  const attendanceSeed = await seedAttendance(db);
  console.log(`attendance: ${attendanceSeed.seeded ? "seeded" : "already/skip"}`);
  const tasksSeed = await seedTasks(db);
  console.log(`tasks/reports: ${tasksSeed.seeded ? "seeded" : "already/skip"}`);
  const financeSeed = await seedFinance(db);
  console.log(`custody/finance/chat: ${financeSeed.seeded ? "seeded" : "already/skip"}`);
  const billsSeed = await seedBills(db);
  console.log(`supplier bills: ${billsSeed.seeded ? "seeded" : "already/skip"}`);
  const payrollSeed = await seedPayroll(db);
  console.log(`payroll: ${payrollSeed.seeded ? "seeded" : "already/skip"}`);

  console.log("\nSeed complete. Dev logins (password for all: %s):", DEV_PASSWORD);
  console.table(
    USERS.map((u) => ({
      username: u.username,
      phone: u.phone ?? "",
      role: u.role,
      name: u.name,
      note: u.mustChangePassword ? "must change password" : "",
    })),
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
