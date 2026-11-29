import { beforeAll, describe, expect, it } from "vitest";
import { GET as authGET, POST as authPOST } from "@/app/api/auth/[...all]/route";
import { db } from "@/lib/db";
import { getCtx } from "@/lib/auth/session";
import { BASE, signIn } from "@/test/auth";
import { buildUser, TEST_PASSWORD } from "@/test/fixtures/users";
import { asRequest } from "@/test/next-headers";

describe("sign-in (Better Auth + phone plugin)", () => {
  let eng: Awaited<ReturnType<typeof buildUser>>;
  beforeAll(async () => {
    eng = await buildUser(db, { role: "SITE_ENGINEER", phone: "01012345678" });
  });

  it("signs in by username, writes auth.login audit and lastLoginAt", async () => {
    const r = await signIn(eng.username, TEST_PASSWORD);
    expect(r.status).toBe(200);
    expect(r.cookie).toMatch(/^trust\.session_token=/);
    const audit = await db.auditLog.findFirst({ where: { action: "auth.login", entityId: eng.id } });
    expect(audit).not.toBeNull();
    expect((await db.user.findUniqueOrThrow({ where: { id: eng.id } })).lastLoginAt).not.toBeNull();
  });

  it.each(["01012345678", "+20 101 234 5678", "٠١٠١٢٣٤٥٦٧٨"])("signs in by phone %s", async (phone) => {
    const r = await signIn(phone, TEST_PASSWORD);
    expect(r.status).toBe(200);
  });

  it("rejects a wrong password and an unknown phone the same way", async () => {
    expect((await signIn(eng.username, "wrong-password")).status).toBe(401);
    expect((await signIn("01099999999", TEST_PASSWORD)).status).toBe(401);
  });

  it("rejects a deactivated user", async () => {
    const banned = await buildUser(db, { banned: true });
    const r = await signIn(banned.username, TEST_PASSWORD);
    expect(r.status).toBe(403);
    expect(JSON.stringify(r.body)).toContain("BANNED_USER");
  });
});

describe("auth HTTP allowlist", () => {
  it.each([
    ["POST", "/api/auth/sign-up/email"],
    ["GET", "/api/auth/admin/list-users"],
    ["POST", "/api/auth/admin/set-role"],
    ["POST", "/api/auth/request-password-reset"],
    ["POST", "/api/auth/change-password"],
  ])("%s %s → 404", async (method, path) => {
    const req = new Request(`${BASE}${path}`, {
      method,
      headers: { "content-type": "application/json", origin: BASE },
      body: method === "POST" ? "{}" : undefined,
    });
    const res = await (method === "GET" ? authGET(req) : authPOST(req));
    expect(res.status).toBe(404);
  });
});

describe("session policy in getCtx", () => {
  it("expires an office session after 12 h and deletes it", async () => {
    const mgr = await buildUser(db, { role: "MANAGER" });
    const { cookie } = await signIn(mgr.username, TEST_PASSWORD);
    asRequest(cookie);
    expect((await getCtx())?.role).toBe("MANAGER");

    await db.session.updateMany({
      where: { userId: mgr.id },
      data: { createdAt: new Date(Date.now() - 13 * 3600_000) },
    });
    asRequest(cookie);
    expect(await getCtx()).toBeNull();
    expect(await db.session.count({ where: { userId: mgr.id } })).toBe(0);
  });

  it("keeps a field session that is 20 days old", async () => {
    const e = await buildUser(db, { role: "SITE_ENGINEER" });
    const { cookie } = await signIn(e.username, TEST_PASSWORD);
    await db.session.updateMany({
      where: { userId: e.id },
      data: { createdAt: new Date(Date.now() - 20 * 86400_000) },
    });
    asRequest(cookie);
    expect((await getCtx())?.userId).toBe(e.id);
  });

  it("loads memberships only for scoped roles and flags a pending password change", async () => {
    const fresh = await buildUser(db, { role: "SITE_ENGINEER", mustChangePassword: true });
    const { cookie } = await signIn(fresh.username, TEST_PASSWORD);
    asRequest(cookie);
    const ctx = await getCtx();
    expect(ctx?.mustChangePassword).toBe(true);
    expect(ctx?.projectIds).toEqual([]);
  });
});
