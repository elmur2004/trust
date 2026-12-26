/**
 * Stock value and variances (docs/modules/05-projects-inventory.md, .claude/skills/stock-movement): what a worker
 * brings back is worth what it left the store for, the cost of a variance is what was actually paid for it, and an
 * approved variance stays visible as "زيادة عن المقايسة".
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { decide } from "@/modules/approvals/service";
import * as projects from "@/modules/projects/service";
import { buildAcceptedVersion } from "@/test/fixtures/projects";
import { buildUser } from "@/test/fixtures/users";
import { storeRows } from "../repo";
import * as svc from "../service";

describe("stock value and variances (real Postgres)", () => {
  let manager: Ctx;
  let supplierId: string;
  let contractorId: string;

  async function activeProject() {
    const f = await buildAcceptedVersion(db, manager, { qty: "100" });
    const p = await projects.createProject(manager, { fromVersionId: f.versionId, lat: "30.1", lng: "31.6" });
    const engineer = await buildUser(db, { role: "SITE_ENGINEER" });
    await projects.addMember(manager, { projectId: p.projectId, userId: engineer.id, role: "SITE_ENGINEER" });
    await projects.setProjectStatus(manager, { projectId: p.projectId, to: "ACTIVE" });
    return { ...f, projectId: p.projectId };
  }
  const move = (
    projectId: string,
    type: "RECEIPT" | "ISSUE" | "RETURN_FROM_WORKER",
    materialId: string,
    unitId: string,
    qty: string,
    extra = {},
  ) =>
    svc.postMovement(manager, {
      projectId,
      type,
      materialId,
      qty,
      unitId,
      supplierId,
      contractorId,
      noPhotoReason: "تسجيل من المكتب",
      ...extra,
    });
  const movement = (id: string) => db.stockMovement.findUniqueOrThrow({ where: { id } });
  const balance = async (projectId: string, materialId: string) => {
    const store = await db.store.findFirstOrThrow({ where: { projectId } });
    return db.stockBalance.findUniqueOrThrow({ where: { storeId_materialId: { storeId: store.id, materialId } } });
  };
  const stockCost = async (projectId: string) =>
    (
      await db.projectCostEntry.aggregate({ where: { projectId, source: "STOCK" }, _sum: { amount: true } })
    )._sum.amount!.toFixed(2);
  const approveVariance = async (movementId: string) => {
    const v = await db.varianceRequest.findUniqueOrThrow({ where: { movementId } });
    const req = await db.approvalRequest.findFirstOrThrow({
      where: { subjectType: "STOCK_VARIANCE", subjectId: v.id },
    });
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
    return v;
  };

  beforeAll(async () => {
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    supplierId = (await db.supplier.create({ data: { name: `مورد ${randomUUID().slice(0, 5)}` } })).id;
    contractorId = (
      await db.contractor.create({ data: { name: `مقاول ${randomUUID().slice(0, 5)}`, trades: ["مباني"] } })
    ).id;
  });

  it("everything issued in the morning, part of it back in the evening: it comes back at what it left for", async () => {
    const a = await activeProject();
    const b = await activeProject();
    const { brick } = a.cat.materials;
    const pcs = a.cat.units.pcs!;
    await move(a.projectId, "RECEIPT", brick.id, pcs, "10", { unitCost: "100" });
    await move(a.projectId, "ISSUE", brick.id, pcs, "10");
    expect((await balance(a.projectId, brick.id)).value.toFixed(2)).toBe("0.00"); // the store is empty
    const back = await move(a.projectId, "RETURN_FROM_WORKER", brick.id, pcs, "3");
    expect((await movement(back.movementId)).totalCost!.toFixed(2)).toBe("300.00"); // was 0.00
    expect((await balance(a.projectId, brick.id)).value.toFixed(2)).toBe("300.00");
    // those three go to another site: it pays for them, this site no longer does
    const t = await svc.createTransfer(manager, {
      fromProjectId: a.projectId,
      toProjectId: b.projectId,
      materialId: brick.id,
      qty: "3",
      unitId: pcs,
    });
    expect((await movement(t.transferOutId)).totalCost!.toFixed(2)).toBe("300.00");
    expect(await stockCost(a.projectId)).toBe("700.00"); // 1000 bought − 300 sent away
  });

  it("a few grams left in the store do not set the price of what comes back", async () => {
    const a = await activeProject();
    const b = await activeProject();
    const { sand } = a.cat.materials;
    const m3 = a.cat.units.m3!;
    await move(a.projectId, "RECEIPT", sand.id, m3, "3", { unitCost: "3.3333" }); // 10.00
    await move(a.projectId, "ISSUE", sand.id, m3, "2.998"); // leaves 0.002 m³ worth 0.01
    expect((await balance(a.projectId, sand.id)).value.toFixed(2)).toBe("0.01");
    const back = await move(a.projectId, "RETURN_FROM_WORKER", sand.id, m3, "2.998");
    expect((await movement(back.movementId)).totalCost!.toFixed(2)).toBe("9.99"); // was 14.99
    expect((await balance(a.projectId, sand.id)).value.toFixed(2)).toBe("10.00");
    const t = await svc.createTransfer(manager, {
      fromProjectId: a.projectId,
      toProjectId: b.projectId,
      materialId: sand.id,
      qty: "3",
      unitId: m3,
    });
    expect((await movement(t.transferOutId)).totalCost!.toFixed(2)).toBe("10.00");
    expect(await stockCost(a.projectId)).toBe("0.00"); // was −5.00: a site cannot have a negative material cost
  });

  it("part of what was issued comes back in two goes: the two returns add up to their share exactly", async () => {
    const a = await activeProject();
    const { brick } = a.cat.materials;
    const pcs = a.cat.units.pcs!;
    await move(a.projectId, "RECEIPT", brick.id, pcs, "7", { unitCost: "1.4286" }); // 10.00
    await move(a.projectId, "ISSUE", brick.id, pcs, "7");
    const r1 = await move(a.projectId, "RETURN_FROM_WORKER", brick.id, pcs, "3");
    const r2 = await move(a.projectId, "RETURN_FROM_WORKER", brick.id, pcs, "4");
    expect((await movement(r1.movementId)).totalCost!.toFixed(2)).toBe("4.29"); // 10 × 3 / 7
    expect((await movement(r2.movementId)).totalCost!.toFixed(2)).toBe("5.71"); // the rest, no piastre lost
    expect((await balance(a.projectId, brick.id)).value.toFixed(2)).toBe("10.00");
  });

  it("the cost of a variance is what the delivery cost, not the estimate's price; off-plan materials have one too", async () => {
    const a = await activeProject();
    const { cement } = a.cat.materials;
    const ton = a.cat.units.ton!;
    // plan: 3 t at 4000. 4 t arrive at 4300: one tonne over, and it cost 4300
    const over = await move(a.projectId, "RECEIPT", cement.id, ton, "4", { unitCost: "4300", varianceReason: "هالك" });
    expect(over.status).toBe("PENDING_APPROVAL");
    const v = await db.varianceRequest.findUniqueOrThrow({ where: { movementId: over.movementId } });
    expect(v.overQty.toFixed(3)).toBe("1.000");
    expect(v.overCost!.toFixed(2)).toBe("4300.00"); // was 4000.00
    // a material that is not in the estimate at all
    const extra = await db.material.create({
      data: { nameAr: `سيليكون ${randomUUID().slice(0, 5)}`, baseUnitId: a.cat.units.pcs!, searchKey: "سيليكون" },
    });
    const off = await move(a.projectId, "RECEIPT", extra.id, a.cat.units.pcs!, "100", {
      unitCost: "500",
      varianceReason: "طلب العميل",
    });
    const v2 = await db.varianceRequest.findUniqueOrThrow({ where: { movementId: off.movementId } });
    expect(v2.overCost!.toFixed(2)).toBe("50000.00"); // was null: it sank to the bottom of the owner's list
    // no price on the delivery: the estimate's price is the only one there is
    const plain = await move(a.projectId, "RECEIPT", a.cat.materials.brick.id, a.cat.units.pcs!, "6000", {
      varianceReason: "زيادة",
    });
    const v3 = await db.varianceRequest.findUniqueOrThrow({ where: { movementId: plain.movementId } });
    expect(v3.overQty.toFixed(3)).toBe("225.000"); // plan 5775
    expect(v3.overCost!.toFixed(2)).toBe("562.50"); // 225 × 2.5
  });

  it("an approved variance stays on the store tab as over the estimate", async () => {
    const a = await activeProject();
    const { cement } = a.cat.materials;
    const ton = a.cat.units.ton!;
    const over = await move(a.projectId, "RECEIPT", cement.id, ton, "4", { unitCost: "4000", varianceReason: "هالك" });
    await approveVariance(over.movementId);
    const row = (await storeRows(manager, a.projectId, "over")).find((r) => r.materialId === cement.id);
    expect(row).toMatchObject({
      over: true,
      variance: "1.000",
      received: "4.000",
      planned: "3.000",
      remaining: "0.000",
    });
    // a change order then takes the material out of the estimate: all 4 received are over it, not more than 4
    const plan = await db.stockPlan.findFirstOrThrow({ where: { projectId: a.projectId, materialId: cement.id } });
    await db.stockPlanRevision.create({
      data: {
        planId: plan.id,
        source: "CHANGE_ORDER",
        sourceId: randomUUID(),
        delta: "-4",
        createdById: manager.userId,
      },
    });
    const gone = (await storeRows(manager, a.projectId, "over")).find((r) => r.materialId === cement.id);
    expect(gone).toMatchObject({ over: true, variance: "4.000", received: "4.000" });
    await db.stockPlanRevision.create({
      data: {
        planId: plan.id,
        source: "CHANGE_ORDER",
        sourceId: randomUUID(),
        delta: "4",
        createdById: manager.userId,
      },
    });
    // an approved off-plan material is still "not in the estimate"
    const extra = await db.material.create({
      data: { nameAr: `فوم ${randomUUID().slice(0, 5)}`, baseUnitId: a.cat.units.pcs!, searchKey: "فوم" },
    });
    const off = await move(a.projectId, "RECEIPT", extra.id, a.cat.units.pcs!, "5", {
      unitCost: "10",
      varianceReason: "طلب",
    });
    await approveVariance(off.movementId);
    const offRow = (await storeRows(manager, a.projectId, "over")).find((r) => r.materialId === extra.id);
    expect(offRow).toMatchObject({ over: true, variance: "5.000", inPlan: false });
    // within the estimate: not flagged
    const brick = (await storeRows(manager, a.projectId, "all")).find((r) => r.materialId === a.cat.materials.brick.id);
    expect(brick).toMatchObject({ over: false, inPlan: true });
  });

  it("a large issue at an average that is not a round price: the total is the figure, the unit cost is its display", async () => {
    const a = await activeProject();
    const pcs = a.cat.units.pcs!;
    const m = await db.material.create({
      data: { nameAr: `مسمار ${randomUUID().slice(0, 5)}`, baseUnitId: pcs, searchKey: "مسمار" },
    });
    for (const unitCost of ["0.3333", "0.3334"]) {
      const r = await move(a.projectId, "RECEIPT", m.id, pcs, "1500", { unitCost, varianceReason: "طلب" });
      await approveVariance(r.movementId);
    }
    // 3000 pieces worth 1000.05: a third of them leaves with a third of the value
    const out = await movement((await move(a.projectId, "ISSUE", m.id, pcs, "1000")).movementId);
    expect([out.totalCost?.toFixed(2), out.unitCost?.toFixed(4)]).toEqual(["333.35", "0.3334"]);
    const b = await balance(a.projectId, m.id);
    expect([b.onHand.toFixed(3), b.value.toFixed(2)]).toEqual(["2000.000", "666.70"]);
    // (the ledger check that runs after this file must accept 1000 × 0.3334 = 333.40 against a stored 333.35)
  });
});
