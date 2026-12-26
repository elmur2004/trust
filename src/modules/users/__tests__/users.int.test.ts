import { describe, expect, it } from "vitest";
import { auth } from "@/lib/auth/auth";
import type { Ctx, Role } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { signIn } from "@/test/auth";
import { buildProject, buildUser, TEST_PASSWORD } from "@/test/fixtures/users";
import { changeRole, createUser, resetPassword, revokeSessions, setActive } from "../service";

const ctxFor = (u: { id: string; role: Role }): Ctx => ({ userId: u.id, role: u.role });
const sessionFor = (cookie: string) => auth.api.getSession({ headers: new Headers({ cookie }) });

describe("changing a role revokes sessions (acceptance)", () => {
  it("deletes every session and writes user.role.change in the same transaction", async () => {
    const owner = await buildUser(db, { role: "OWNER" });
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    const a = await signIn(eng.username, TEST_PASSWORD);
    const b = await signIn(eng.username, TEST_PASSWORD);
    expect(await sessionFor(a.cookie!)).not.toBeNull();

    const r = await changeRole(ctxFor(owner), { userId: eng.id, role: "STOREKEEPER", reason: "نقل للمخازن" });
    expect(r.revokedSessions).toBe(2);
    expect(await sessionFor(a.cookie!)).toBeNull();
    expect(await sessionFor(b.cookie!)).toBeNull();
    const row = await db.auditLog.findFirstOrThrow({ where: { action: "user.role.change", entityId: eng.id } });
    expect(row.before).toEqual({ role: "SITE_ENGINEER" });
    expect(row.after).toMatchObject({ role: "STOREKEEPER", reason: "نقل للمخازن", revokedSessions: 2 });
  });

  it("a new role leaves the running sites of the old one, never the only engineer of an active site", async () => {
    const owner = await buildUser(db, { role: "OWNER" });
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    const other = await buildUser(db, { role: "SITE_ENGINEER" });
    const member = (userId: string) => ({ userId, role: "SITE_ENGINEER" as const });
    const running = (await buildProject(db, { members: [member(eng.id)] })).project;
    const ended = (await buildProject(db, { members: [member(eng.id)] })).project;
    await db.project.update({ where: { id: ended.id }, data: { status: "CLOSED" } });
    const sites = async () =>
      (await db.projectMember.findMany({ where: { userId: eng.id }, select: { projectId: true } })).map(
        (m) => m.projectId,
      );
    const change = () => changeRole(ctxFor(owner), { userId: eng.id, role: "DESIGNER", reason: "اتنقل للتصميم" });

    await expect(change()).rejects.toThrow(/ROLE_LAST_ENGINEER/);
    expect((await db.user.findUniqueOrThrow({ where: { id: eng.id } })).role).toBe("SITE_ENGINEER");
    expect((await sites()).sort()).toEqual([ended.id, running.id].sort());

    await db.projectMember.create({ data: { projectId: running.id, ...member(other.id) } });
    await change();
    expect(await sites()).toEqual([ended.id]); // who worked on a closed project stays on its team
    const row = await db.auditLog.findFirstOrThrow({ where: { action: "user.role.change", entityId: eng.id } });
    expect(row.after).toMatchObject({ role: "DESIGNER", leftSites: [running.id] });
  });

  it("a refused change leaves role and sessions untouched", async () => {
    const mgr = await buildUser(db, { role: "MANAGER" });
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    await signIn(eng.username, TEST_PASSWORD);
    await expect(changeRole(ctxFor(mgr), { userId: eng.id, role: "OWNER", reason: "ترقية" })).rejects.toThrow(
      /FORBIDDEN/,
    );
    expect((await db.user.findUniqueOrThrow({ where: { id: eng.id } })).role).toBe("SITE_ENGINEER");
    expect(await db.session.count({ where: { userId: eng.id } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "user.role.change", entityId: eng.id } })).toBe(0);
  });
});

describe("escalation rules", () => {
  it("MANAGER cannot grant OWNER/MANAGER/ACCOUNTANT nor touch privileged accounts", async () => {
    const mgr = await buildUser(db, { role: "MANAGER" });
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    const acc = await buildUser(db, { role: "ACCOUNTANT" });
    for (const role of ["OWNER", "MANAGER", "ACCOUNTANT"] as Role[]) {
      await expect(changeRole(ctxFor(mgr), { userId: eng.id, role, reason: "ترقية" })).rejects.toThrow(/FORBIDDEN/);
    }
    await expect(changeRole(ctxFor(mgr), { userId: acc.id, role: "SITE_ENGINEER", reason: "تخفيض" })).rejects.toThrow(
      /FORBIDDEN/,
    );
    await expect(resetPassword(ctxFor(mgr), { userId: acc.id })).rejects.toThrow(/FORBIDDEN/);
    await expect(
      changeRole(ctxFor(mgr), { userId: eng.id, role: "STOREKEEPER", reason: "نقل" }),
    ).resolves.toBeDefined();
  });

  it("nobody changes their own account", async () => {
    const owner = await buildUser(db, { role: "OWNER" });
    await expect(changeRole(ctxFor(owner), { userId: owner.id, role: "MANAGER", reason: "خطأ" })).rejects.toThrow(
      /SELF_CHANGE/,
    );
    await expect(setActive(ctxFor(owner), { userId: owner.id, active: false, reason: "خطأ" })).rejects.toThrow(
      /SELF_CHANGE/,
    );
  });

  it("the last active OWNER cannot be demoted or deactivated", async () => {
    await db.user.updateMany({ where: { role: "OWNER" }, data: { banned: true } }); // isolate from other tests
    const a = await buildUser(db, { role: "OWNER" });
    const b = await buildUser(db, { role: "OWNER" });
    // two active owners: b may be deactivated
    await setActive(ctxFor(a), { userId: b.id, active: false, reason: "إجازة طويلة" });
    // a is now the only active owner: neither demotion nor deactivation is allowed (actor b's ctx still acts as OWNER)
    await expect(changeRole(ctxFor(b), { userId: a.id, role: "MANAGER", reason: "تنظيم" })).rejects.toThrow(
      /LAST_OWNER/,
    );
    await expect(setActive(ctxFor(b), { userId: a.id, active: false, reason: "غلط" })).rejects.toThrow(/LAST_OWNER/);
    expect((await db.user.findUniqueOrThrow({ where: { id: a.id } })).role).toBe("OWNER");
  });

  it("ACCOUNTANT manages client accounts only", async () => {
    const acc = await buildUser(db, { role: "ACCOUNTANT" });
    const { client } = await buildProject(db);
    const r = await createUser(ctxFor(acc), {
      name: "عميل جديد",
      username: `client${Date.now()}`,
      role: "CLIENT",
      clientId: client.id,
      phone: null,
    });
    expect(r.oneTimePassword).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    expect((await db.client.findUniqueOrThrow({ where: { id: client.id } })).portalUserId).toBe(r.userId);
    await expect(
      createUser(ctxFor(acc), { name: "مهندس", username: `eng${Date.now()}`, role: "SITE_ENGINEER", phone: null }),
    ).rejects.toThrow(/FORBIDDEN/);
  });
});

describe("account lifecycle", () => {
  it("createUser stores a usable one-time password and forces a change", async () => {
    const owner = await buildUser(db, { role: "OWNER" });
    const username = `newuser${Date.now()}`;
    const r = await createUser(ctxFor(owner), {
      name: "م. جديد",
      username,
      role: "SITE_ENGINEER",
      phone: "01155555555",
    });
    const login = await signIn("01155555555", r.oneTimePassword);
    expect(login.status).toBe(200);
    const u = await db.user.findUniqueOrThrow({ where: { id: r.userId } });
    expect(u.mustChangePassword).toBe(true);
    expect(u.email).toBe(`${username}@users.trust.invalid`);
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "user.create", entityId: r.userId } });
    expect(JSON.stringify(audit.after)).not.toContain(r.oneTimePassword);
  });

  it("rejects a duplicate username or phone with a clear code", async () => {
    const owner = await buildUser(db, { role: "OWNER" });
    const existing = await buildUser(db, { phone: "01266666666" });
    await expect(
      createUser(ctxFor(owner), { name: "x", username: existing.username, role: "SITE_ENGINEER", phone: null }),
    ).rejects.toThrow(/USERNAME_TAKEN/);
    await expect(
      createUser(ctxFor(owner), {
        name: "x",
        username: `fresh${Date.now()}`,
        role: "SITE_ENGINEER",
        phone: "01266666666",
      }),
    ).rejects.toThrow(/PHONE_TAKEN/);
  });

  it("resetPassword revokes sessions and the old password stops working", async () => {
    const owner = await buildUser(db, { role: "OWNER" });
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    const before = await signIn(eng.username, TEST_PASSWORD);
    const { oneTimePassword } = await resetPassword(ctxFor(owner), { userId: eng.id });
    expect(await sessionFor(before.cookie!)).toBeNull();
    expect((await signIn(eng.username, TEST_PASSWORD)).status).toBe(401);
    expect((await signIn(eng.username, oneTimePassword)).status).toBe(200);
  });

  it("deactivation revokes sessions and blocks sign-in; activation restores it", async () => {
    const owner = await buildUser(db, { role: "OWNER" });
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    const s = await signIn(eng.username, TEST_PASSWORD);
    await setActive(ctxFor(owner), { userId: eng.id, active: false, reason: "ترك العمل" });
    expect(await sessionFor(s.cookie!)).toBeNull();
    expect((await signIn(eng.username, TEST_PASSWORD)).status).toBe(403);
    await setActive(ctxFor(owner), { userId: eng.id, active: true, reason: "رجع" });
    expect((await signIn(eng.username, TEST_PASSWORD)).status).toBe(200);
  });

  it("revokeSessions closes every session of the target", async () => {
    const mgr = await buildUser(db, { role: "MANAGER" });
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    await signIn(eng.username, TEST_PASSWORD);
    const r = await revokeSessions(ctxFor(mgr), { userId: eng.id });
    expect(r.revokedSessions).toBe(1);
    expect(await db.auditLog.count({ where: { action: "user.sessions.revoke", entityId: eng.id } })).toBe(1);
  });
});

describe("authz review follow-ups", () => {
  it("two owners deactivating each other at once can never leave zero active owners", async () => {
    await db.user.updateMany({ where: { role: "OWNER" }, data: { banned: true } });
    const a = await buildUser(db, { role: "OWNER" });
    const b = await buildUser(db, { role: "OWNER" });
    const results = await Promise.allSettled([
      setActive(ctxFor(a), { userId: b.id, active: false, reason: "سباق" }),
      setActive(ctxFor(b), { userId: a.id, active: false, reason: "سباق" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.user.count({ where: { role: "OWNER", banned: false } })).toBe(1);
  });

  it("non-admins get 403 for real and unknown ids alike (no probing)", async () => {
    const client = await buildUser(db, { role: "CLIENT" });
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    for (const userId of [eng.id, "does-not-exist"]) {
      await expect(resetPassword(ctxFor(client), { userId })).rejects.toThrow(/FORBIDDEN/);
      await expect(changeRole(ctxFor(eng), { userId, role: "STOREKEEPER", reason: "محاولة" })).rejects.toThrow(
        /FORBIDDEN/,
      );
    }
  });
});
