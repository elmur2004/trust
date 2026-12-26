import "server-only";
import { idsMatching } from "@/lib/arabic-search";
import { assertCan, can, isRole, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { Forbidden } from "@/lib/errors";
import { toUserRow, type UserRow } from "./dto";

/** Users list for the settings screen. ACCOUNTANT only sees client accounts (they only manage those). */
export async function listUsers(ctx: Ctx, f: { q?: string } = {}): Promise<UserRow[]> {
  if (!can(ctx, "user.manageStaff") && !can(ctx, "user.manageClientAccounts")) throw Forbidden();
  const onlyClients = !can(ctx, "user.manageStaff");
  const rows = await db.user.findMany({
    where: {
      ...(onlyClients ? { role: "CLIENT" } : {}),
      ...(f.q?.trim() ? { id: { in: await idsMatching("user", f.q) } } : {}),
    },
    orderBy: [{ banned: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      name: true,
      username: true,
      phone: true,
      role: true,
      banned: true,
      lastLoginAt: true,
      mustChangePassword: true,
      client: { select: { name: true } },
    },
  });
  return rows.filter((r) => isRole(r.role)).map(toUserRow);
}

/** Clients that do not have a portal account yet, by name (any spelling), code or phone. */
export async function searchLinkableClients(
  ctx: Ctx,
  q: string,
): Promise<{ id: string; name: string; code: string }[]> {
  assertCan(ctx, "user.manageClientAccounts");
  return db.client.findMany({
    where: { portalUserId: null, ...(q.trim() ? { id: { in: await idsMatching("Client", q) } } : {}) },
    orderBy: { name: "asc" },
    select: { id: true, name: true, code: true },
    take: 20,
  });
}

export async function countActiveUsers(ctx: Ctx): Promise<number> {
  assertCan(ctx, "dashboard.view");
  return db.user.count({ where: { banned: false } });
}
