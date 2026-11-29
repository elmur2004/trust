/** Small builders for integration tests (never rely on the full seed). */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import type { Role } from "@/lib/auth/permissions";
import { hashSecret, insertUser } from "@/modules/users/core";

export const TEST_PASSWORD = "Test@12345";
let hashed: Promise<string> | null = null;
const passwordHash = () => (hashed ??= hashSecret(TEST_PASSWORD));

let n = 0;
export async function buildUser(
  db: PrismaClient,
  input: Partial<{
    username: string;
    name: string;
    role: Role;
    phone: string;
    mustChangePassword: boolean;
    banned: boolean;
  }> = {},
) {
  n += 1;
  const role = input.role ?? "SITE_ENGINEER";
  const username = input.username ?? `${role.toLowerCase().replace("_", "")}${n}${randomUUID().slice(0, 4)}`;
  const hash = await passwordHash();
  const id = await db.$transaction((tx) =>
    insertUser(tx, {
      name: input.name ?? `مستخدم ${n}`,
      username,
      phone: input.phone ?? null,
      role,
      passwordHash: hash,
      mustChangePassword: input.mustChangePassword ?? false,
    }),
  );
  if (input.banned) await db.user.update({ where: { id }, data: { banned: true, banReason: "test" } });
  return { id, username, role };
}

let p = 0;
export async function buildProject(
  db: PrismaClient,
  opts: { members?: { userId: string; role: "SITE_ENGINEER" | "CLIENT" | "MANAGER" | "STOREKEEPER" }[] } = {},
) {
  p += 1;
  const tag = randomUUID().slice(0, 6);
  const client = await db.client.create({ data: { code: `CL-T-${tag}`, name: `عميل ${p}`, phone: "01000000000" } });
  const project = await db.project.create({
    data: { code: `PRJ-T-${tag}`, name: `موقع ${p}`, clientId: client.id, lat: "30.1", lng: "31.6", status: "ACTIVE" },
  });
  const store = await db.store.create({ data: { kind: "SITE", name: `مخزن ${p}`, projectId: project.id } });
  for (const m of opts.members ?? []) {
    await db.projectMember.create({ data: { projectId: project.id, userId: m.userId, role: m.role } });
  }
  return { project, client, store };
}
