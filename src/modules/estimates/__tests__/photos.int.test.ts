/**
 * Pictures of an estimate against Postgres (docs/modules/03-estimates-boq.md → Acceptance, "Pictures"): who may add
 * them, how many there may be, where they are printed, and what they are copied with.
 */
import { randomUUID } from "node:crypto";
import { PgBoss } from "pg-boss";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/estimates/[versionId]/photos/route";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { storage } from "@/lib/storage";
import { decide } from "@/modules/approvals/service";
import { buildBrickCatalog } from "@/test/fixtures/catalog";
import { buildUser } from "@/test/fixtures/users";
import { buildEstimatePdfData } from "../pdf-data";
import { addPhoto, removePhoto, setPhotoCaptions } from "../photo-service";
import { getEditor } from "../repo";
import * as svc from "../service";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("@/lib/auth/session", () => ({ requireCtx: async () => who.ctx }));

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    const { body } = toProblem(e);
    return (body.details as { message: string }[] | undefined)?.[0]?.message ?? body.code;
  }
};

describe("estimate pictures (real Postgres)", () => {
  let manager: Ctx;
  let accountant: Ctx;
  let cat: Awaited<ReturnType<typeof buildBrickCatalog>>;
  let boss: PgBoss;
  let jpeg: Buffer;
  let n = 0;

  const newClient = () =>
    db.client.create({
      data: { code: `CL-P-${++n}-${Date.now()}`, name: "عميل تجريبي", phone: `0109000${1000 + n}`, address: "التجمع" },
    });
  async function draft() {
    const e = await svc.createEstimate(manager, {
      from: { kind: "blank" },
      title: "شقة بصور",
      regionId: cat.region.id,
      clientId: (await newClient()).id,
      areaM2: "120",
    });
    const { sectionId } = await svc.addSection(manager, { versionId: e.versionId, titleAr: "مباني" });
    await svc.addLine(manager, {
      versionId: e.versionId,
      sectionId,
      catalogItemId: cat.item.id,
      qty: "10",
      clientSuppliedMaterials: false,
    });
    return { ...e, sectionId };
  }
  const add = (versionId: string, sectionId: string | null = null, over: object = {}, ctx = manager) =>
    addPhoto(ctx, { versionId, sectionId, clientMutationId: randomUUID(), data: jpeg, mime: "image/jpeg", ...over });
  const photos = async (versionId: string) => (await getEditor(manager, versionId))!.photos;
  const send = async (versionId: string) => {
    await svc.submitForReview(manager, versionId);
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: versionId, status: "PENDING" } });
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
    await svc.sendVersion(manager, versionId);
  };

  beforeAll(async () => {
    boss = new PgBoss({ connectionString: process.env.DATABASE_URL!, schema: "pgboss", schedule: false });
    boss.on("error", () => undefined);
    await boss.start();
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    accountant = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    cat = await buildBrickCatalog(db);
    jpeg = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#884422" } })
      .jpeg()
      .toBuffer();
  });
  afterAll(async () => {
    const g = globalThis as unknown as { trustBoss?: Promise<PgBoss> };
    await (await g.trustBoss)?.stop({ graceful: false });
    await boss.stop({ graceful: false });
  });

  it("one cover, the newest; up to three under a section, with their captions, in the client's file only", async () => {
    const d = await draft();
    const first = await add(d.versionId);
    const cover = await add(d.versionId);
    const inSection = [];
    for (let i = 0; i < 3; i++) inSection.push(await add(d.versionId, d.sectionId));
    expect(await code(add(d.versionId, d.sectionId))).toBe("TOO_MANY_PHOTOS");
    await setPhotoCaptions(manager, {
      versionId: d.versionId,
      captions: [
        { photoId: inSection[0]!.photoId, caption: "  نفس التشطيب في مشروع سابق " },
        { photoId: inSection[1]!.photoId, caption: " " },
      ],
    });
    const list = await photos(d.versionId);
    expect(list.map((p) => [p.id, p.sectionId, p.caption])).toEqual([
      [cover.photoId, null, null],
      [inSection[0]!.photoId, d.sectionId, "نفس التشطيب في مشروع سابق"],
      [inSection[1]!.photoId, d.sectionId, null],
      [inSection[2]!.photoId, d.sectionId, null],
    ]);
    expect(first.photoId).not.toBe(cover.photoId);

    const keyOf = async (id: string) =>
      (await db.estimatePhoto.findUniqueOrThrow({ where: { id }, include: { asset: true } })).asset.storageKey;
    const pdf = await buildEstimatePdfData(db, d.versionId, "client-summary");
    expect(pdf.cover).toBe(await keyOf(cover.photoId));
    expect(pdf.sections[0]!.photos.map((p) => p.caption)).toEqual(["نفس التشطيب في مشروع سابق", null, null]);
    expect((await storage.get(pdf.cover!)).byteLength).toBeGreaterThan(0);
    const internal = await buildEstimatePdfData(db, d.versionId, "internal-costing");
    expect([internal.cover, internal.sections[0]!.photos]).toEqual([null, []]);

    await removePhoto(manager, { photoId: inSection[1]!.photoId });
    expect((await photos(d.versionId)).map((p) => p.id)).toEqual([
      cover.photoId,
      inSection[0]!.photoId,
      inSection[2]!.photoId,
    ]);
    // there is room for one more, and it comes last
    const again = await add(d.versionId, d.sectionId);
    expect((await photos(d.versionId)).at(-1)!.id).toBe(again.photoId);
  });

  it("the same upload sent twice is one picture, and only its sender gets it back", async () => {
    const d = await draft();
    const clientMutationId = randomUUID();
    const [a, b] = await Promise.all([
      add(d.versionId, d.sectionId, { clientMutationId }),
      add(d.versionId, d.sectionId, { clientMutationId }),
    ]);
    expect((await add(d.versionId, d.sectionId, { clientMutationId })).photoId).toBe(a.photoId);
    expect(b.photoId).toBe(a.photoId);
    expect(await photos(d.versionId)).toHaveLength(1);
    const owner: Ctx = { userId: (await buildUser(db, { role: "OWNER" })).id, role: "OWNER" };
    expect(await code(add(d.versionId, d.sectionId, { clientMutationId }, owner))).toBe("DUPLICATE_MUTATION");
  });

  it("refuses who may not edit, a section of another estimate, a file that is no picture; a refusal leaves no file", async () => {
    const [d, other] = [await draft(), await draft()];
    const put = vi.spyOn(storage, "put");
    const remove = vi.spyOn(storage, "remove");
    expect(await code(add(d.versionId, null, {}, accountant))).toBe("FORBIDDEN");
    expect(await code(add(d.versionId, null, { data: Buffer.from("not a picture") }))).toBe("NOT_AN_IMAGE");
    expect(await code(add(d.versionId, null, { mime: "application/pdf" }))).toBe("NOT_AN_IMAGE");
    expect(put).not.toHaveBeenCalled();
    expect(await code(add(d.versionId, other.sectionId))).toBe("NOT_FOUND");
    expect(put).toHaveBeenCalled();
    expect(remove.mock.calls.map(([k]) => k).sort()).toEqual(put.mock.calls.map(([k]) => k).sort());
    vi.restoreAllMocks();

    const theirs = await add(other.versionId, other.sectionId);
    const captions = [{ photoId: theirs.photoId, caption: "x" }];
    expect(await code(setPhotoCaptions(manager, { versionId: d.versionId, captions }))).toBe("NOT_FOUND");
    expect(await code(setPhotoCaptions(accountant, { versionId: other.versionId, captions }))).toBe("FORBIDDEN");
    expect(await code(removePhoto(accountant, { photoId: theirs.photoId }))).toBe("FORBIDDEN");
    expect(await photos(d.versionId)).toEqual([]);
  });

  it("frozen with the version that was sent; the next version and a template's estimates start with them, another client's copy does not", async () => {
    const d = await draft();
    const cover = await add(d.versionId);
    await add(d.versionId, d.sectionId);
    const revision = (await getEditor(manager, d.versionId))!.version.editRevision;
    await setPhotoCaptions(manager, {
      versionId: d.versionId,
      captions: [{ photoId: (await photos(d.versionId))[1]!.id, caption: "عينة" }],
    });
    // another open page of this estimate must know it is behind
    expect((await getEditor(manager, d.versionId))!.version.editRevision).toBe(revision + 1);
    const template = await svc.saveAsTemplate(manager, { versionId: d.versionId, title: "قالب من مقايسة عميل" });
    const templateVersion = await db.estimateVersion.findFirstOrThrow({ where: { estimateId: template.templateId } });
    expect(await photos(templateVersion.id)).toEqual([]); // a client's own pictures stay with them
    const copy = await svc.createEstimate(manager, {
      from: { kind: "copy", versionId: d.versionId },
      title: "شقة عميل تاني",
      regionId: cat.region.id,
    });
    expect(await photos(copy.versionId)).toEqual([]);

    // the company's own pictures, put in its template once
    const [section] = await db.estimateSection.findMany({ where: { versionId: templateVersion.id } });
    await add(templateVersion.id, section!.id);
    const fresh = await svc.createEstimate(manager, {
      from: { kind: "template", templateId: template.templateId },
      title: "شقة من القالب",
      regionId: cat.region.id,
    });
    const [got] = await photos(fresh.versionId);
    expect(got).toMatchObject({ sectionId: (await getEditor(manager, fresh.versionId))!.sections[0]!.id });

    await send(d.versionId);
    expect(await code(add(d.versionId))).toBe("LOCKED");
    expect(await code(removePhoto(manager, { photoId: cover.photoId }))).toBe("LOCKED");
    await expect(db.$executeRaw`DELETE FROM "EstimatePhoto" WHERE "id" = ${cover.photoId}`).rejects.toThrow(
      /immutable/i,
    );
    const next = await svc.createNextVersion(manager, d.estimateId);
    const copied = await photos(next.versionId);
    expect(copied.map((p) => [p.sectionId === null, p.caption])).toEqual([
      [true, null],
      [false, "عينة"],
    ]);
    // taking it off the new version leaves the one that was sent as it is
    await removePhoto(manager, { photoId: copied[0]!.id });
    expect((await photos(d.versionId))[0]!.id).toBe(cover.photoId);
  });

  it("the route takes one picture and answers with the page's fresh data", async () => {
    const d = await draft();
    const post = async (fields: Record<string, string | File>, ctx = manager) => {
      who.ctx = ctx;
      const body = new FormData();
      for (const [k, v] of Object.entries(fields)) body.set(k, v);
      const res = await POST(new Request("http://localhost/api", { method: "POST", body }) as never, {
        params: Promise.resolve({ versionId: d.versionId }),
      });
      return { status: res.status, body: await res.json() };
    };
    const file = new File([new Uint8Array(jpeg)], "واجهة.jpg", { type: "image/jpeg" });
    const clientMutationId = randomUUID();
    const r = await post({ file, clientMutationId, sectionId: d.sectionId });
    expect(r.status).toBe(200);
    expect(r.body.data.editor.photos).toMatchObject([{ sectionId: d.sectionId, caption: null }]);
    expect((await post({ clientMutationId })).body.details[0].message).toBe("FILE_REQUIRED");
    expect((await post({ file, clientMutationId: "x" })).status).toBe(422);
    expect((await post({ file, clientMutationId: randomUUID() }, accountant)).status).toBe(403);
  });
});
