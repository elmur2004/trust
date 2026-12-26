/**
 * Account management (docs/modules/01-auth-roles.md). All writes in one transaction with an AuditLog row.
 * Escalation: only OWNER touches OWNER/MANAGER/ACCOUNTANT accounts; nobody manages their own account here;
 * the last active OWNER cannot be demoted or deactivated. Role change / reset / deactivate revoke sessions.
 */
import "server-only";
import { headers } from "next/headers";
import { isAPIError } from "better-auth/api";
import { audit } from "@/lib/audit";
import { auth } from "@/lib/auth/auth";
import { assertCan, can, canManageAccount, isRole, type Ctx, type Role } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, DomainError, Forbidden, NotFound } from "@/lib/errors";
import { leaveSitesOfOldRole, syncClientMembership } from "@/modules/projects/membership";
import {
  generateOneTimePassword,
  hashSecret,
  insertUser,
  revokeAllSessions,
  setCredentialPassword,
  syntheticEmail,
} from "./core";
import type { ChangePasswordInput, ChangeRoleInput, CreateUserInput, SetActiveInput, UpdateUserInput } from "./schema";

const manageActionFor = (role: Role) => (role === "CLIENT" ? "user.manageClientAccounts" : "user.manageStaff");

/** Coarse gate before any lookup, so non-admins cannot probe which user ids exist (404 vs 403). */
function assertAccountAdmin(ctx: Ctx) {
  if (!can(ctx, "user.manageStaff") && !can(ctx, "user.manageClientAccounts")) throw Forbidden();
}

async function loadTarget(tx: Tx, userId: string) {
  const u = await tx.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, banned: true, username: true },
  });
  if (!u || !isRole(u.role)) throw NotFound("المستخدم");
  return { ...u, role: u.role };
}

function assertManage(ctx: Ctx, targetUserId: string, targetRole: Role) {
  if (targetUserId === ctx.userId) throw Conflict("SELF_CHANGE", "مينفعش تعدّل حسابك أنت من هنا");
  assertCan(ctx, manageActionFor(targetRole));
  if (!canManageAccount(ctx.role, targetRole)) throw Forbidden();
}

async function assertNotLastOwner(tx: Tx, target: { id: string; role: Role }) {
  if (target.role !== "OWNER") return;
  // Lock the active owners first so two owners demoting each other at once cannot both pass the count.
  await tx.$queryRaw`SELECT "id" FROM "user" WHERE "role" = 'OWNER' AND "banned" = false FOR UPDATE`;
  const others = await tx.user.count({ where: { role: "OWNER", banned: false, id: { not: target.id } } });
  if (others === 0) throw Conflict("LAST_OWNER", "لازم يفضل أونر واحد على الأقل");
}

async function assertUniqueIdentity(tx: Tx, username: string, phone: string | null | undefined, self?: string) {
  const taken = (u: { id: string } | null) => !!u && u.id !== self;
  if (taken(await tx.user.findUnique({ where: { username }, select: { id: true } })))
    throw Conflict("USERNAME_TAKEN", "اسم المستخدم ده مستخدم قبل كده");
  if (phone && taken(await tx.user.findUnique({ where: { phone }, select: { id: true } })))
    throw Conflict("PHONE_TAKEN", "رقم الموبايل ده مربوط بحساب تاني");
}

export async function createUser(
  ctx: Ctx,
  input: CreateUserInput,
): Promise<{ userId: string; oneTimePassword: string }> {
  assertCan(ctx, manageActionFor(input.role));
  if (!canManageAccount(ctx.role, input.role)) throw Forbidden();

  const oneTimePassword = generateOneTimePassword();
  const passwordHash = await hashSecret(oneTimePassword);

  const userId = await db.$transaction(async (tx) => {
    await assertUniqueIdentity(tx, input.username, input.phone);
    if (input.role === "CLIENT") {
      const client = await tx.client.findUnique({ where: { id: input.clientId! }, select: { portalUserId: true } });
      if (!client) throw NotFound("العميل");
      if (client.portalUserId) throw Conflict("CLIENT_HAS_ACCOUNT", "العميل ده له حساب بالفعل");
    }
    const id = await insertUser(tx, {
      name: input.name,
      username: input.username,
      phone: input.phone ?? null,
      role: input.role,
      passwordHash,
      mustChangePassword: true,
    });
    if (input.role === "CLIENT") {
      await tx.client.update({ where: { id: input.clientId! }, data: { portalUserId: id } });
      await syncClientMembership(tx, input.clientId!);
    }
    await audit(tx, {
      actorId: ctx.userId,
      action: "user.create",
      entityType: "User",
      entityId: id,
      after: {
        username: input.username,
        role: input.role,
        phone: input.phone ?? null,
        clientId: input.clientId ?? null,
      },
    });
    return id;
  });
  return { userId, oneTimePassword };
}

/** Name, username and phone. The person keeps their sessions: nothing about what they may do changes. */
export async function updateUser(ctx: Ctx, input: UpdateUserInput): Promise<void> {
  await db.$transaction(async (tx) => {
    assertAccountAdmin(ctx);
    const target = await loadTarget(tx, input.userId);
    assertManage(ctx, target.id, target.role);
    const before = await tx.user.findUniqueOrThrow({
      where: { id: target.id },
      select: { name: true, username: true, phone: true, email: true },
    });
    const after = { name: input.name, username: input.username, phone: input.phone };
    if (before.name === after.name && before.username === after.username && before.phone === after.phone) return;
    await assertUniqueIdentity(tx, input.username, input.phone, target.id);
    // a made-up address follows the username, or a new account with the old name would collide with it
    const madeUp = before.username && before.email === syntheticEmail(before.username);
    await tx.user.update({
      where: { id: target.id },
      data: {
        ...after,
        displayUsername: input.username,
        ...(madeUp ? { email: syntheticEmail(input.username) } : {}),
      },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "user.update",
      entityType: "User",
      entityId: target.id,
      before: { name: before.name, username: before.username, phone: before.phone },
      after,
    });
  });
}

export async function changeRole(ctx: Ctx, input: ChangeRoleInput): Promise<{ revokedSessions: number }> {
  return db.$transaction(async (tx) => {
    assertAccountAdmin(ctx);
    const target = await loadTarget(tx, input.userId);
    assertManage(ctx, target.id, target.role);
    if (!canManageAccount(ctx.role, input.role)) throw Forbidden();
    if (target.role === input.role) return { revokedSessions: 0 };
    if (target.role === "CLIENT" || input.role === "CLIENT")
      throw Conflict("CLIENT_ROLE_FIXED", "حسابات العملاء مينفعش يتغيّر دورها");
    if (input.role !== "OWNER") await assertNotLastOwner(tx, target);

    const leftSites = await leaveSitesOfOldRole(tx, target.id, input.role);
    await tx.user.update({ where: { id: target.id }, data: { role: input.role } });
    const revokedSessions = await revokeAllSessions(tx, target.id);
    await audit(tx, {
      actorId: ctx.userId,
      action: "user.role.change",
      entityType: "User",
      entityId: target.id,
      before: { role: target.role },
      after: { role: input.role, reason: input.reason, revokedSessions, leftSites },
    });
    return { revokedSessions };
  });
}

export async function resetPassword(ctx: Ctx, input: { userId: string }): Promise<{ oneTimePassword: string }> {
  const oneTimePassword = generateOneTimePassword();
  const passwordHash = await hashSecret(oneTimePassword);
  await db.$transaction(async (tx) => {
    assertAccountAdmin(ctx);
    const target = await loadTarget(tx, input.userId);
    if (target.id === ctx.userId) throw Conflict("SELF_CHANGE", "مينفعش تعدّل حسابك أنت من هنا");
    assertCan(ctx, "user.resetPassword");
    if (!canManageAccount(ctx.role, target.role)) throw Forbidden();

    await setCredentialPassword(tx, target.id, passwordHash);
    await tx.user.update({ where: { id: target.id }, data: { mustChangePassword: true } });
    const revokedSessions = await revokeAllSessions(tx, target.id);
    await audit(tx, {
      actorId: ctx.userId,
      action: "user.password.reset",
      entityType: "User",
      entityId: target.id,
      after: { revokedSessions },
    });
  });
  return { oneTimePassword };
}

export async function revokeSessions(ctx: Ctx, input: { userId: string }): Promise<{ revokedSessions: number }> {
  return db.$transaction(async (tx) => {
    assertAccountAdmin(ctx);
    const target = await loadTarget(tx, input.userId);
    if (target.id === ctx.userId) throw Conflict("SELF_CHANGE", "مينفعش تعدّل حسابك أنت من هنا");
    assertCan(ctx, "user.revokeSessions");
    if (!canManageAccount(ctx.role, target.role)) throw Forbidden();
    const revokedSessions = await revokeAllSessions(tx, target.id);
    await audit(tx, {
      actorId: ctx.userId,
      action: "user.sessions.revoke",
      entityType: "User",
      entityId: target.id,
      after: { revokedSessions },
    });
    return { revokedSessions };
  });
}

export async function setActive(ctx: Ctx, input: SetActiveInput): Promise<void> {
  await db.$transaction(async (tx) => {
    assertAccountAdmin(ctx);
    const target = await loadTarget(tx, input.userId);
    assertManage(ctx, target.id, target.role);
    if (target.banned === !input.active) return;
    if (!input.active) await assertNotLastOwner(tx, target);

    await tx.user.update({
      where: { id: target.id },
      data: input.active
        ? { banned: false, banReason: null, banExpires: null }
        : { banned: true, banReason: input.reason, banExpires: null },
    });
    const revokedSessions = input.active ? 0 : await revokeAllSessions(tx, target.id);
    // no more push to the phones of a deactivated account (a new sign-in subscribes again)
    if (!input.active)
      await tx.pushSubscription.updateMany({
        where: { userId: target.id, disabledAt: null },
        data: { disabledAt: new Date() },
      });
    if (input.active && target.role === "CLIENT") {
      const client = await tx.client.findFirst({ where: { portalUserId: target.id }, select: { id: true } });
      if (client) await syncClientMembership(tx, client.id);
    }
    await audit(tx, {
      actorId: ctx.userId,
      action: input.active ? "user.activate" : "user.deactivate",
      entityType: "User",
      entityId: target.id,
      after: { reason: input.reason, revokedSessions },
    });
  });
}

/** Own password change through Better Auth (verifies the current password, rotates the session). */
export async function changeOwnPassword(ctx: Ctx, input: ChangePasswordInput): Promise<void> {
  try {
    await auth.api.changePassword({
      body: { currentPassword: input.currentPassword, newPassword: input.newPassword, revokeOtherSessions: true },
      headers: await headers(),
    });
  } catch (e) {
    if (isAPIError(e) && e.status !== "INTERNAL_SERVER_ERROR")
      throw new DomainError("WRONG_PASSWORD", "كلمة المرور الحالية غير صحيحة", 422);
    throw e;
  }
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: ctx.userId }, data: { mustChangePassword: false } });
    await audit(tx, { actorId: ctx.userId, action: "auth.password.change", entityType: "User", entityId: ctx.userId });
  });
}

export async function setOwnLocale(ctx: Ctx, locale: "ar" | "en"): Promise<void> {
  await db.user.update({ where: { id: ctx.userId }, data: { locale } });
}
