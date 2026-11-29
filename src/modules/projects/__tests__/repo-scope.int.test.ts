import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx, Role } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { expectPortalSafe } from "@/test/portal-safety";
import { listMyProjects } from "@/modules/portal/repo";
import { assertProjectAccess, listProjects } from "../repo";

/** Scope leakage: SITE_ENGINEER and CLIENT see member projects only; office roles and STOREKEEPER see all. */
describe("project repo scope", () => {
  let mine: string;
  let other: string;
  const ctx: Record<string, Ctx> = {};

  let foreignMembership: string;

  beforeAll(async () => {
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    const client = await buildUser(db, { role: "CLIENT" });
    const built = await buildProject(db, {
      members: [
        { userId: eng.id, role: "SITE_ENGINEER" },
        { userId: client.id, role: "CLIENT" },
      ],
    });
    mine = built.project.id;
    await db.client.update({ where: { id: built.client.id }, data: { portalUserId: client.id } });
    other = (await buildProject(db)).project.id;
    // staff mistakenly add the client as a member of ANOTHER client's project: still invisible to them
    foreignMembership = (await buildProject(db, { members: [{ userId: client.id, role: "CLIENT" }] })).project.id;

    const mk = (id: string, role: Role, scoped: boolean, clientId?: string): Ctx => ({
      userId: id,
      role,
      clientId,
      projectIds: scoped ? [mine] : undefined,
    });
    ctx.eng = mk(eng.id, "SITE_ENGINEER", true);
    ctx.client = mk(client.id, "CLIENT", true, built.client.id);
    ctx.unlinkedClient = mk(client.id, "CLIENT", true);
    for (const role of ["OWNER", "MANAGER", "ACCOUNTANT", "STOREKEEPER"] as Role[]) {
      const u = await buildUser(db, { role });
      ctx[role] = mk(u.id, role, false);
    }
  });

  it("a client never sees another client's project, even as a member; an unlinked client sees nothing", async () => {
    const ids = (await listMyProjects(ctx.client!)).map((p) => p.id);
    expect(ids).not.toContain(foreignMembership);
    expect(await listMyProjects(ctx.unlinkedClient!)).toEqual([]);
  });

  it.each(["eng", "client"])("%s lists only member projects", async (who) => {
    const ids = (await listProjects(ctx[who]!)).map((p) => p.id);
    expect(ids).toContain(mine);
    expect(ids).not.toContain(other);
  });

  it.each(["OWNER", "MANAGER", "ACCOUNTANT", "STOREKEEPER"])("%s lists every project", async (who) => {
    const ids = (await listProjects(ctx[who]!)).map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining([mine, other]));
  });

  it("assertProjectAccess: 403 for foreign or unknown ids (scoped), 404 for unknown ids (office)", async () => {
    await expect(assertProjectAccess(ctx.eng!, mine)).resolves.toBeUndefined();
    await expect(assertProjectAccess(ctx.eng!, other)).rejects.toThrow(/FORBIDDEN/);
    await expect(assertProjectAccess(ctx.eng!, "nope")).rejects.toThrow(/FORBIDDEN/);
    await expect(assertProjectAccess(ctx.MANAGER!, "nope")).rejects.toThrow(/NOT_FOUND/);
  });

  it("portal returns only the client's projects as safe DTOs", async () => {
    const rows = await listMyProjects(ctx.client!);
    expect(rows.map((r) => r.id)).toEqual([mine]);
    expectPortalSafe(rows);
    await expect(listMyProjects(ctx.eng!)).rejects.toThrow(/FORBIDDEN/);
  });
});
