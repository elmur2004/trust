import { beforeAll, describe, expect, it } from "vitest";
import { GET } from "@/app/api/v1/field/projects/[projectId]/store/route";
import { db } from "@/lib/db";
import { BASE, signIn } from "@/test/auth";
import { buildProject, buildUser, TEST_PASSWORD } from "@/test/fixtures/users";
import { asRequest } from "@/test/next-headers";

/** Acceptance (01-auth-roles): "An engineer requesting another project's store via URL gets 403." */
describe("GET /api/v1/field/projects/:projectId/store", () => {
  let p1: string;
  let p2: string;
  const cookies: Record<string, string> = {};

  beforeAll(async () => {
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    const sk = await buildUser(db, { role: "STOREKEEPER" });
    const client = await buildUser(db, { role: "CLIENT" });
    const mgr = await buildUser(db, { role: "MANAGER" });
    p1 = (
      await buildProject(db, {
        members: [
          { userId: eng.id, role: "SITE_ENGINEER" },
          { userId: client.id, role: "CLIENT" },
        ],
      })
    ).project.id;
    p2 = (await buildProject(db)).project.id;
    for (const [k, u] of Object.entries({ eng, sk, client, mgr }))
      cookies[k] = (await signIn(u.username, TEST_PASSWORD)).cookie!;
  });

  const call = async (who: string | null, projectId: string) => {
    asRequest(who ? cookies[who]! : null);
    const res = await GET(new Request(`${BASE}/api/v1/field/projects/${projectId}/store`), {
      params: Promise.resolve({ projectId }),
    });
    return {
      status: res.status,
      body: (await res.json()) as { ok: boolean; code?: string; data?: { projectId: string } },
    };
  };

  it("engineer reads their own site store", async () => {
    const r = await call("eng", p1);
    expect(r.status).toBe(200);
    expect(r.body.data?.projectId).toBe(p1);
  });

  it("engineer gets 403 for another site and for an unknown id (no probing)", async () => {
    expect(await call("eng", p2)).toMatchObject({ status: 403, body: { ok: false, code: "FORBIDDEN" } });
    expect(await call("eng", "does-not-exist")).toMatchObject({ status: 403, body: { code: "FORBIDDEN" } });
  });

  it("storekeeper oversees every site store", async () => {
    expect((await call("sk", p2)).status).toBe(200);
    expect((await call("sk", "does-not-exist")).status).toBe(404);
  });

  it("clients and office roles cannot use the field API", async () => {
    expect((await call("client", p1)).status).toBe(403);
    expect((await call("mgr", p1)).status).toBe(403);
  });

  it("anonymous requests get 401", async () => {
    expect(await call(null, p1)).toMatchObject({ status: 401, body: { code: "UNAUTHORIZED" } });
  });
});
