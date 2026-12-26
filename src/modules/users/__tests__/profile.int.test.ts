/** Editing a person's details, finding people by Arabic name, linkable clients and the language on sign-in. */
import { describe, expect, it } from "vitest";
import type { Ctx, Role } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { signIn } from "@/test/auth";
import { buildUser, TEST_PASSWORD } from "@/test/fixtures/users";
import { listUsers, searchLinkableClients } from "../repo";
import { updateUserInput } from "../schema";
import { createUser, updateUser } from "../service";

const ctxFor = (u: { id: string; role: Role }): Ctx => ({ userId: u.id, role: u.role });
const actor = async (role: Role) => ctxFor(await buildUser(db, { role }));
const input = (userId: string, name: string, username: string, phone = "") =>
  updateUserInput.parse({ userId, name, username, phone });

describe("editing a user", () => {
  it("changes name, username and phone, keeps the sessions, audits, and normalises the phone", async () => {
    const mgr = await actor("MANAGER");
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    const session = await signIn(eng.username, TEST_PASSWORD);
    await updateUser(mgr, input(eng.id, "محمود السيد", "mahmoud.sayed", "+20 100 111 2233"));
    const u = await db.user.findUniqueOrThrow({ where: { id: eng.id } });
    expect(u).toMatchObject({ name: "محمود السيد", username: "mahmoud.sayed", phone: "01001112233" });
    expect(u.displayUsername).toBe("mahmoud.sayed");
    expect(u.email).toBe("mahmoud.sayed@users.trust.invalid"); // the old address is free for a new account
    expect(await db.session.count({ where: { userId: eng.id } })).toBe(1);
    expect(session.cookie).toBeTruthy();
    expect((await signIn("mahmoud.sayed", TEST_PASSWORD)).cookie).toBeTruthy();
    const row = await db.auditLog.findFirstOrThrow({ where: { action: "user.update", entityId: eng.id } });
    expect(row.after).toMatchObject({ username: "mahmoud.sayed", phone: "01001112233" });
  });

  it("refuses a username or phone that belongs to someone else, and accounts the actor may not manage", async () => {
    const mgr = await actor("MANAGER");
    const a = await buildUser(db, { role: "SITE_ENGINEER" });
    const b = await buildUser(db, { role: "SITE_ENGINEER" });
    await updateUser(mgr, input(a.id, "أحمد", a.username, "01011111111"));
    await expect(updateUser(mgr, input(b.id, "بسام", a.username))).rejects.toThrow(/USERNAME_TAKEN/);
    await expect(updateUser(mgr, input(b.id, "بسام", b.username, "01011111111"))).rejects.toThrow(/PHONE_TAKEN/);
    const acc = await buildUser(db, { role: "ACCOUNTANT" });
    await expect(updateUser(mgr, input(acc.id, "محاسب", acc.username))).rejects.toThrow(/FORBIDDEN/);
    await expect(updateUser(mgr, input(mgr.userId, "أنا", "me.myself"))).rejects.toThrow(/SELF_CHANGE/);
    await expect(updateUser(await actor("SITE_ENGINEER"), input(b.id, "بسام", b.username))).rejects.toThrow(
      /FORBIDDEN/,
    );
  });
});

describe("finding people", () => {
  it("finds a user by name whatever the Arabic spelling, inside what the actor may see", async () => {
    const owner = await actor("OWNER");
    await createUser(owner, { name: "أسامة فتحي", username: "osama.f", role: "STOREKEEPER" });
    const found = await listUsers(owner, { q: "اسامه" });
    expect(found.map((u) => u.name)).toEqual(["أسامة فتحي"]);
    expect(await listUsers(await actor("ACCOUNTANT"), { q: "اسامه" })).toEqual([]);
  });

  it("searches every client without an account, not only the first names", async () => {
    const owner = await actor("OWNER");
    await db.client.createMany({
      data: Array.from({ length: 30 }, (_, i) => ({
        code: `CL-T-${i}`,
        name: `عميل ${String(i).padStart(2, "0")}`,
        phone: `0100000${String(i).padStart(4, "0")}`,
        stage: "LEAD" as const,
      })),
    });
    await db.client.create({ data: { code: "CL-T-Z", name: "يحيى إبراهيم", phone: "01099999999", stage: "LEAD" } });
    expect((await searchLinkableClients(owner, "ابراهيم")).map((c) => c.name)).toEqual(["يحيى إبراهيم"]);
    await expect(searchLinkableClients(await actor("STOREKEEPER"), "")).rejects.toThrow(/FORBIDDEN/);
  });
});
