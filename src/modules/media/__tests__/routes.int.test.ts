/** /api/media/:id behind nginx (X-Accel-Redirect) and what a refused ZIP link shows. */
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { GET as file } from "@/app/api/media/[id]/route";
import { GET as zip } from "@/app/api/media/zip/route";
import { publishToClient } from "../gallery";
import { uploadImage } from "../service";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("@/lib/auth/session", () => ({ requireCtx: async () => who.ctx }));

describe("media routes (real Postgres)", () => {
  let manager: Ctx, client: Ctx;
  let projectId: string, photo: string;

  beforeAll(async () => {
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    const p = await buildProject(db);
    projectId = p.project.id;
    const cu = await buildUser(db, { role: "CLIENT" });
    await db.projectMember.create({ data: { projectId, userId: cu.id, role: "CLIENT" } });
    await db.client.update({ where: { id: p.client.id }, data: { portalUserId: cu.id } });
    client = { userId: cu.id, role: "CLIENT", clientId: p.client.id, projectIds: [projectId] };
    photo = (
      await uploadImage(manager, {
        data: await sharp({ create: { width: 40, height: 30, channels: 3, background: "#336699" } })
          .jpeg()
          .toBuffer(),
        mime: "image/jpeg",
        kind: "PHOTO",
        projectId,
        clientMutationId: randomUUID(),
      })
    ).mediaId;
    await publishToClient(manager, { projectId, mediaIds: [photo] });
  }, 120_000);
  afterAll(() => vi.unstubAllEnvs());

  const get = (ctx: Ctx) => {
    who.ctx = ctx;
    return file(new Request(`http://x/api/media/${photo}`), { params: Promise.resolve({ id: photo }) });
  };

  it("hands the file to nginx when MEDIA_ACCEL is on, with the same cache rules", async () => {
    vi.stubEnv("MEDIA_ACCEL", "1");
    const staff = await get(manager);
    expect(staff.headers.get("x-accel-redirect")).toMatch(/^\/protected-media\/media\/.+\.webp$/);
    expect(staff.headers.get("cache-control")).toBe("private, max-age=3600");
    expect(await staff.text()).toBe("");
    const mine = await get(client);
    expect(mine.headers.get("x-accel-redirect")).toMatch(/\.wm\.webp$/);
    expect(mine.headers.get("cache-control")).toBe("no-store");
    vi.stubEnv("MEDIA_ACCEL", "0");
    const plain = await get(client);
    expect(plain.headers.get("x-accel-redirect")).toBeNull();
    expect((await plain.arrayBuffer()).byteLength).toBeGreaterThan(0);
    // nginx must not add its own Cache-Control over the app's
    const conf = readFileSync("deploy/nginx/trust.conf", "utf8");
    const block = conf.slice(conf.indexOf("location /protected-media/"));
    expect(block.slice(0, block.indexOf("}"))).not.toContain("add_header Cache-Control");
  });

  it("a ZIP link that is refused shows a page to a person, never raw JSON", async () => {
    await db.portalLock.create({ data: { projectId, rule: "MANUAL", lockedById: manager.userId } });
    who.ctx = client;
    const ask = (accept: string) =>
      zip(new Request(`http://x/api/media/zip?projectId=${projectId}`, { headers: { accept } }), {
        params: Promise.resolve({}),
      });
    const page = await ask("text/html,application/xhtml+xml");
    expect(page.status).toBe(423);
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(await page.text()).toContain('dir="rtl"');
    expect((await ask("*/*")).headers.get("content-type")).toContain("json");
  });
});
