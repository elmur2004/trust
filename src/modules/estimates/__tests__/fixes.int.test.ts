import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { decide } from "@/modules/approvals/service";
import { buildBrickCatalog } from "@/test/fixtures/catalog";
import { buildUser } from "@/test/fixtures/users";
import { getEditor } from "../repo";
import * as svc from "../service";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    const { body } = toProblem(e);
    return (body.details as { message: string }[] | undefined)?.[0]?.message ?? body.code;
  }
};

describe("estimates: review fixes (real Postgres)", () => {
  let manager: Ctx;
  let cat: Awaited<ReturnType<typeof buildBrickCatalog>>;
  let boss: PgBoss;
  let n = 0;

  const newClient = (name: string) =>
    db.client.create({
      data: { code: `CL-F-${++n}-${Date.now()}`, name, phone: `0102000${String(1000 + n)}`, address: "العبور" },
    });
  async function draft(clientId: string | null, itemId = cat.item.id, contractorId: string | null = null) {
    const e = await svc.createEstimate(manager, {
      from: { kind: "blank" },
      title: "شقة",
      regionId: cat.region.id,
      clientId,
    });
    const { sectionId } = await svc.addSection(manager, { versionId: e.versionId, titleAr: "مباني" });
    const { lineId } = await svc.addLine(manager, {
      versionId: e.versionId,
      sectionId,
      catalogItemId: itemId,
      contractorId,
      qty: "10",
      clientSuppliedMaterials: false,
    });
    return { ...e, sectionId, lineId };
  }
  const revision = async (id: string) => (await db.estimateVersion.findUniqueOrThrow({ where: { id } })).editRevision;
  const header = async (
    versionId: string,
    rest: Omit<Parameters<typeof svc.updateHeader>[1], "versionId" | "expectedRevision">,
  ) => svc.updateHeader(manager, { versionId, expectedRevision: await revision(versionId), ...rest });
  async function send(versionId: string) {
    await svc.submitForReview(manager, versionId);
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: versionId, status: "PENDING" } });
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
    await svc.sendVersion(manager, versionId);
  }
  const clientIdOf = async (id: string) => (await db.estimate.findUniqueOrThrow({ where: { id } })).clientId;

  beforeAll(async () => {
    boss = new PgBoss({ connectionString: process.env.DATABASE_URL!, schema: "pgboss", schedule: false });
    boss.on("error", () => undefined);
    await boss.start();
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    cat = await buildBrickCatalog(db);
  });
  afterAll(async () => {
    const g = globalThis as unknown as { trustBoss?: Promise<PgBoss> };
    await (await g.trustBoss)?.stop({ graceful: false });
    await boss.stop({ graceful: false });
  });

  it("the client of a sent estimate cannot be changed or cleared from a newer draft", async () => {
    const ahmed = await newClient("أحمد");
    const sara = await newClient("سارة");
    const d = await draft(ahmed.id);
    expect((await getEditor(manager, d.versionId))!.estimate.clientFixed).toBe(false);
    await send(d.versionId);
    const v2 = await svc.createNextVersion(manager, d.estimateId);
    expect((await getEditor(manager, v2.versionId))!.estimate.clientFixed).toBe(true);
    expect(await code(header(v2.versionId, { clientId: sara.id }))).toBe("CLIENT_ALREADY_SENT");
    expect(await code(header(v2.versionId, { clientId: null }))).toBe("CLIENT_ALREADY_SENT");
    // saving other details with the same client is still fine
    expect(await code(header(v2.versionId, { clientId: ahmed.id, title: "عنوان" }))).toBe("OK");
    await svc.recordClientDecision(manager, { versionId: d.versionId, decision: "ACCEPTED" });
    expect(await clientIdOf(d.estimateId)).toBe(ahmed.id);
  });

  it("a sent estimate with no client still takes one from its draft, unless a project was made from it", async () => {
    const a = await newClient("منى");
    const b = await newClient("هدى");
    const d = await draft(a.id);
    await send(d.versionId);
    await db.estimate.update({ where: { id: d.estimateId }, data: { clientId: null } });
    const v2 = await svc.createNextVersion(manager, d.estimateId);
    await db.project.create({
      data: { code: `PR-F-${Date.now()}`, name: "مشروع", clientId: a.id, estimateId: d.estimateId },
    });
    expect(await code(header(v2.versionId, { clientId: b.id }))).toBe("PROJECT_EXISTS");
    await db.project.deleteMany({ where: { estimateId: d.estimateId } });
    expect(await code(header(v2.versionId, { clientId: b.id }))).toBe("OK");
    expect(await clientIdOf(d.estimateId)).toBe(b.id);
  });

  it("copying drops the hand price of lines it cannot re-price and re-prices lines of archived contractors", async () => {
    const hassan = await db.contractor.create({ data: { name: "حسن", searchKey: "حسن" } });
    await db.laborRate.create({
      data: {
        itemId: cat.item.id,
        contractorId: hassan.id,
        unitRate: "200",
        effectiveFrom: new Date("2026-01-01T00:00:00Z"),
      },
    });
    const d = await draft((await newClient("علي")).id, cat.item.id, hassan.id);
    await svc.overrideLinePrice(manager, { lineId: d.lineId, unitPrice: "80", reason: "اتفاق قديم" });
    const old = await db.catalogItem.create({
      data: {
        nameAr: `مقطوع قديم ${cat.tag}`,
        categoryId: cat.category.id,
        unitId: cat.units.m2!,
        pricingMode: "FIXED",
        fixedUnitPrice: "500",
        searchKey: "مقطوع قديم",
      },
    });
    const second = await svc.addLine(manager, {
      versionId: d.versionId,
      sectionId: d.sectionId,
      catalogItemId: old.id,
      qty: "1",
      clientSuppliedMaterials: false,
    });
    await svc.overrideLinePrice(manager, { lineId: second.lineId, unitPrice: "80", reason: "اتفاق قديم" });
    await db.contractor.update({ where: { id: hassan.id }, data: { isActive: false } });
    await db.catalogItem.update({ where: { id: old.id }, data: { isActive: false } });

    const copy = await svc.createEstimate(manager, {
      from: { kind: "copy", versionId: d.versionId },
      title: "نسخة",
      regionId: cat.region.id,
    });
    expect(copy).toMatchObject({ keptOldPrices: 1, lostContractor: 1 });
    const lines = await db.estimateLine.findMany({
      where: { versionId: copy.versionId },
      orderBy: { sortOrder: "asc" },
    });
    expect(lines.map((l) => [l.overrideUnitPrice, l.overrideReason, l.overrideById])).toEqual([
      [null, null, null],
      [null, null, null],
    ]);
    expect(lines[0]!.contractorId).toBeNull();
    expect(lines[0]!.laborUnitCostSnapshot.toString()).toBe("85");
    expect(lines[1]!.lineTotal.toString()).toBe("500");
  });
});
