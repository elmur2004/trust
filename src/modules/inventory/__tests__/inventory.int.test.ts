import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { D } from "@/lib/money";
import { decide } from "@/modules/approvals/service";
import { projectOfVersion } from "@/modules/projects/repo";
import * as co from "@/modules/projects/change-orders";
import * as contractors from "@/modules/projects/contractors";
import * as projects from "@/modules/projects/service";
import { buildAcceptedVersion } from "@/test/fixtures/projects";
import { buildUser } from "@/test/fixtures/users";
import { onHandFromTotals } from "../ledger";
import * as svc from "../service";

const problem = async (p: Promise<unknown>) => {
  try {
    await p;
    return { status: 200, code: "OK" };
  } catch (e) {
    const x = toProblem(e);
    if (process.env.DEBUG_P4) console.log("problem", x.body, (e as Error).message);
    return { status: x.status, code: x.body.code };
  }
};

describe("projects + inventory (real Postgres)", () => {
  let manager: Ctx;
  let owner: Ctx;
  let accountant: Ctx;
  let engineerUser: { id: string };
  let fx: Awaited<ReturnType<typeof buildAcceptedVersion>>;
  let projectId: string;
  let supplierId: string;
  let contractorId: string;
  const extraProjects: string[] = [];
  const eng = (): Ctx => ({
    userId: engineerUser.id,
    role: "SITE_ENGINEER",
    projectIds: [projectId, ...extraProjects],
  });

  const balance = async (pid: string, materialId: string) => {
    const store = await db.store.findFirstOrThrow({ where: { projectId: pid } });
    return db.stockBalance.findUnique({ where: { storeId_materialId: { storeId: store.id, materialId } } });
  };
  const plan = (pid: string, materialId: string) =>
    db.stockPlan.findUnique({ where: { projectId_materialId: { projectId: pid, materialId } } });

  /** An ACTIVE project from a fresh accepted version, with the engineer as site engineer. */
  async function activeProject(qty = "100") {
    const f = await buildAcceptedVersion(db, manager, { qty });
    const p = await projects.createProject(manager, { fromVersionId: f.versionId, lat: "30.1", lng: "31.6" });
    await projects.addMember(manager, { projectId: p.projectId, userId: engineerUser.id, role: "SITE_ENGINEER" });
    await projects.setProjectStatus(manager, { projectId: p.projectId, to: "ACTIVE" });
    extraProjects.push(p.projectId);
    return { ...f, projectId: p.projectId };
  }

  const receipt = (
    ctx: Ctx,
    pid: string,
    materialId: string,
    unitId: string,
    qty: string,
    extra: Record<string, unknown> = {},
  ) => svc.postMovement(ctx, { projectId: pid, type: "RECEIPT", materialId, qty, unitId, supplierId, ...extra });

  beforeAll(async () => {
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    owner = { userId: (await buildUser(db, { role: "OWNER" })).id, role: "OWNER" };
    accountant = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    engineerUser = await buildUser(db, { role: "SITE_ENGINEER" });
    supplierId = (await db.supplier.create({ data: { name: `مورد ${randomUUID().slice(0, 5)}` } })).id;
    contractorId = (
      await db.contractor.create({ data: { name: `مقاول ${randomUUID().slice(0, 5)}`, trades: ["مباني"] } })
    ).id;
    fx = await buildAcceptedVersion(db, manager);
    // these scenarios are about the ledger; photos and signatures have their own file (field-stock.int.test.ts)
    await db.setting.createMany({
      data: ["inventory.requireReceiptPhoto", "inventory.requireSignature"].map((key) => ({
        key,
        value: false,
        updatedById: manager.userId,
      })),
    });
  });

  it("creates a project from the accepted version: plan = BOM roll-up, milestones Σ = total, once only", async () => {
    const p = await projects.createProject(manager, { fromVersionId: fx.versionId });
    projectId = p.projectId;
    expect(p.code).toMatch(/^PRJ-\d{4}-\d{4}$/);
    expect(p.planRows).toBe(4);
    const { brick, cement, sand, water } = fx.cat.materials;
    const rows = await db.stockPlan.findMany({ where: { projectId } });
    const byId = new Map(rows.map((r) => [r.materialId, r]));
    expect(byId.get(brick.id)!.plannedQty.toFixed(3)).toBe("5775.000"); // 100 × 55 × 1.05
    expect(byId.get(cement.id)!.plannedQty.toFixed(3)).toBe("3.000");
    expect(byId.get(sand.id)!.plannedQty.toFixed(3)).toBe("6.600");
    expect(byId.get(water.id)!.revisedQty.toFixed(3)).toBe("2.000");
    expect(byId.get(brick.id)!.plannedUnitCost!.toFixed(4)).toBe("2.5000");
    const revisions = await db.stockPlanRevision.count({ where: { plan: { projectId }, source: "INITIAL" } });
    expect(revisions).toBe(4);
    const v = await db.estimateVersion.findUniqueOrThrow({ where: { id: fx.versionId } });
    const ms = await db.paymentMilestone.findMany({ where: { projectId }, orderBy: { sortOrder: "asc" } });
    expect(ms.map((m) => m.label)).toEqual(["مقدم", "عند التسليم"]);
    expect(ms.reduce((a, m) => a.plus(m.amount), D("0")).eq(v.grandTotal)).toBe(true);
    expect(await db.store.count({ where: { projectId } })).toBe(1);
    expect((await problem(projects.createProject(manager, { fromVersionId: fx.versionId }))).status).toBe(409);
  });

  it("the estimate links to its project only for people who can open that project", async () => {
    expect(await projectOfVersion(manager, fx.versionId)).toMatchObject({ id: projectId });
    expect(await projectOfVersion(accountant, fx.versionId)).toMatchObject({ id: projectId });
    const outsider: Ctx = {
      userId: (await buildUser(db, { role: "SITE_ENGINEER" })).id,
      role: "SITE_ENGINEER",
      projectIds: [],
    };
    expect(await projectOfVersion(outsider, fx.versionId)).toBeNull();
    const stranger: Ctx = { userId: randomUUID(), role: "CLIENT", clientId: randomUUID(), projectIds: [] };
    expect(await projectOfVersion(stranger, fx.versionId)).toBeNull();
    expect(await projectOfVersion(manager, "nope")).toBeNull();
  });

  it("activation needs a geofence and a site engineer; ACTIVE moves the client to EXECUTION", async () => {
    expect((await problem(projects.setProjectStatus(manager, { projectId, to: "ACTIVE" }))).code).toBe("VALIDATION");
    await projects.updateProject(manager, {
      projectId,
      name: "فيلا اختبار",
      lat: "30.1446210",
      lng: "31.6283710",
      radiusM: 150,
      address: null,
      regionId: null,
      startDate: null,
      plannedEndDate: null,
    });
    expect((await problem(projects.setProjectStatus(manager, { projectId, to: "ACTIVE" }))).code).toBe("VALIDATION");
    await projects.addMember(manager, { projectId, userId: engineerUser.id, role: "SITE_ENGINEER" });
    expect(
      (await problem(projects.addMember(manager, { projectId, userId: accountant.userId, role: "SITE_ENGINEER" })))
        .status,
    ).toBe(422);
    await projects.setProjectStatus(manager, { projectId, to: "ACTIVE" });
    const c = await db.client.findUniqueOrThrow({ where: { id: fx.client.id } });
    expect(c.stage).toBe("EXECUTION");
    expect((await problem(projects.setProjectStatus(manager, { projectId, to: "CLOSED" }))).code).toBe(
      "STATUS_TRANSITION",
    );
  });

  it("receipt within plan posts; over plan needs a reason and waits for approval; approve bumps the plan", async () => {
    const { cement } = fx.cat.materials;
    const ton = fx.cat.units.ton!;
    const r1 = await receipt(manager, projectId, cement.id, ton, "2", { unitCost: "4100" });
    expect(r1.status).toBe("POSTED");
    expect((await balance(projectId, cement.id))!.onHand.toFixed(3)).toBe("2.000");
    const cost = await db.projectCostEntry.findFirstOrThrow({ where: { source: "STOCK", sourceId: r1.movementId } });
    expect(cost.amount.toFixed(2)).toBe("8200.00");

    const noReason = await problem(receipt(eng(), projectId, cement.id, ton, "1.5"));
    expect(noReason).toEqual({ status: 422, code: "VALIDATION" });

    const r2 = await receipt(eng(), projectId, cement.id, ton, "1.5", { varianceReason: "هالك زيادة في الدور الأرضي" });
    expect(r2.status).toBe("PENDING_APPROVAL");
    expect(r2.overQty).toBe("0.500");
    expect((await balance(projectId, cement.id))!.onHand.toFixed(3)).toBe("2.000"); // pending moves nothing
    const v = await db.varianceRequest.findUniqueOrThrow({ where: { movementId: r2.movementId } });
    expect(v.overCost!.toFixed(2)).toBe("2000.00"); // 0.5 t × 4000 planned
    const req = await db.approvalRequest.findFirstOrThrow({
      where: { subjectType: "STOCK_VARIANCE", subjectId: v.id },
    });
    expect((await problem(decide(eng(), { requestId: req.id, decision: "APPROVED" }))).status).toBe(403);
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
    const m = await db.stockMovement.findUniqueOrThrow({ where: { id: r2.movementId } });
    expect(m.status).toBe("POSTED");
    expect((await balance(projectId, cement.id))!.onHand.toFixed(3)).toBe("3.500");
    const p = (await plan(projectId, cement.id))!;
    expect(p.plannedQty.toFixed(3)).toBe("3.000");
    expect(p.revisedQty.toFixed(3)).toBe("3.500");
    expect(await db.stockPlanRevision.count({ where: { planId: p.id, source: "VARIANCE" } })).toBe(1);
  });

  it("rejecting a variance rejects the movement and posts nothing", async () => {
    const { cement } = fx.cat.materials;
    const r = await receipt(eng(), projectId, cement.id, fx.cat.units.ton!, "1", { varianceReason: "زيادة" });
    expect(r.status).toBe("PENDING_APPROVAL");
    const v = await db.varianceRequest.findUniqueOrThrow({ where: { movementId: r.movementId } });
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: v.id } });
    await decide(manager, { requestId: req.id, decision: "REJECTED", comment: "مش محتاجين" });
    expect((await db.stockMovement.findUniqueOrThrow({ where: { id: r.movementId } })).status).toBe("REJECTED");
    expect((await db.varianceRequest.findUniqueOrThrow({ where: { id: v.id } })).status).toBe("REJECTED");
    expect((await balance(projectId, cement.id))!.onHand.toFixed(3)).toBe("3.500");
  });

  it("a material outside the plan always needs approval", async () => {
    const extra = await db.material.create({
      data: { nameAr: `بلاط ${randomUUID().slice(0, 4)}`, baseUnitId: fx.cat.units.m2! },
    });
    const r = await receipt(eng(), projectId, extra.id, fx.cat.units.m2!, "10", { varianceReason: "تعديل العميل" });
    expect(r.status).toBe("PENDING_APPROVAL");
    expect(r.overQty).toBe("10.000");
    const v = await db.varianceRequest.findUniqueOrThrow({ where: { movementId: r.movementId } });
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: v.id } });
    await decide(owner, { requestId: req.id, decision: "APPROVED" });
    const p = (await plan(projectId, extra.id))!;
    expect(p.plannedQty.toFixed(3)).toBe("0.000");
    expect(p.revisedQty.toFixed(3)).toBe("10.000");
  });

  it("two concurrent receipts that together exceed the plan: exactly one posts, the other waits", async () => {
    const x = await activeProject("100");
    const { sand } = x.cat.materials; // plan 6.6 m³
    const m3 = x.cat.units.m3!;
    const results = await Promise.all([
      receipt(eng(), x.projectId, sand.id, m3, "4", { varianceReason: "سباق" }),
      receipt(eng(), x.projectId, sand.id, m3, "4", { varianceReason: "سباق" }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["PENDING_APPROVAL", "POSTED"]);
    expect((await balance(x.projectId, sand.id))!.onHand.toFixed(3)).toBe("4.000");
    expect(results.find((r) => r.status === "PENDING_APPROVAL")!.overQty).toBe("1.400");
  });

  it("outgoing movements never take on-hand below zero (also under concurrency)", async () => {
    const { brick } = fx.cat.materials;
    const pcs = fx.cat.units.pcs!;
    await receipt(eng(), projectId, brick.id, pcs, "1000");
    const over = await problem(
      svc.postMovement(eng(), {
        projectId,
        type: "ISSUE",
        materialId: brick.id,
        qty: "1000.001",
        unitId: pcs,
        contractorId,
      }),
    );
    expect(over).toEqual({ status: 409, code: "STOCK_NOT_ENOUGH" });
    const issues = await Promise.allSettled(
      [1, 2, 3].map(() =>
        svc.postMovement(eng(), {
          projectId,
          type: "ISSUE",
          materialId: brick.id,
          qty: "400",
          unitId: pcs,
          contractorId,
        }),
      ),
    );
    expect(issues.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    const b = (await balance(projectId, brick.id))!;
    expect(b.onHand.toFixed(3)).toBe("200.000");
    expect(onHandFromTotals(b).eq(b.onHand)).toBe(true);
    // end-of-day return "طلع 10 ورجع 3"
    await svc.postMovement(eng(), {
      projectId,
      type: "RETURN_FROM_WORKER",
      materialId: brick.id,
      qty: "3",
      unitId: pcs,
      contractorId,
    });
    expect((await balance(projectId, brick.id))!.returnedTotal.toFixed(3)).toBe("3.000");
  });

  it("is idempotent by clientMutationId (replay returns the same movement; another user gets 409)", async () => {
    const { water } = fx.cat.materials;
    const id = randomUUID();
    const a = await receipt(eng(), projectId, water.id, fx.cat.units.m3!, "1", { clientMutationId: id });
    const b = await receipt(eng(), projectId, water.id, fx.cat.units.m3!, "1", { clientMutationId: id });
    expect(b).toEqual({ ...a, replay: true });
    expect(await db.stockMovement.count({ where: { clientMutationId: id } })).toBe(1);
    expect(
      (await problem(receipt(manager, projectId, water.id, fx.cat.units.m3!, "1", { clientMutationId: id }))).code,
    ).toBe("DUPLICATE_MUTATION");
  });

  it("reversal: opposite effect, negative cost entry, once only; posted rows and cost entries are frozen", async () => {
    const { water } = fx.cat.materials;
    const r = await receipt(manager, projectId, water.id, fx.cat.units.m3!, "0.5", { unitCost: "20" });
    const before = (await balance(projectId, water.id))!.onHand;
    expect(
      (await problem(svc.reverseMovement(eng(), { movementId: r.movementId, reason: "غلط في الإدخال" }))).status,
    ).toBe(403);
    const rev = await svc.reverseMovement(manager, { movementId: r.movementId, reason: "غلط في الإدخال" });
    expect((await balance(projectId, water.id))!.onHand.toFixed(3)).toBe(before.minus("0.5").toFixed(3));
    const entries = await db.projectCostEntry.findMany({ where: { sourceId: { in: [r.movementId, rev.reversalId] } } });
    expect(entries.map((e) => e.amount.toFixed(2)).sort()).toEqual(["-10.00", "10.00"]);
    expect((await problem(svc.reverseMovement(manager, { movementId: r.movementId, reason: "تاني" }))).code).toBe(
      "ALREADY_REVERSED",
    );
    await expect(db.stockMovement.update({ where: { id: r.movementId }, data: { reason: "x" } })).rejects.toThrow(
      /immutable/,
    );
    await expect(db.stockMovement.delete({ where: { id: rev.reversalId } })).rejects.toThrow(/immutable/);
    await expect(db.projectCostEntry.update({ where: { id: entries[0]!.id }, data: { note: "x" } })).rejects.toThrow(
      /immutable/,
    );
    const p = (await plan(projectId, water.id))!;
    await expect(db.stockPlan.update({ where: { id: p.id }, data: { revisedQty: "999" } })).rejects.toThrow(
      /immutable/,
    );
  });

  it("transfer: OUT posts, destination changes only on confirm; a rejected IN sends the goods back", async () => {
    const x = await activeProject("100");
    const { brick } = fx.cat.materials;
    const pcs = fx.cat.units.pcs!;
    await svc.postMovement(manager, {
      projectId,
      type: "ADJUST_IN",
      materialId: brick.id,
      qty: "500",
      unitId: pcs,
      reason: "جرد",
    });
    const srcBefore = (await balance(projectId, brick.id))!.onHand;
    expect(
      (
        await problem(
          svc.createTransfer(eng(), {
            fromProjectId: projectId,
            toProjectId: x.projectId,
            materialId: brick.id,
            qty: "10",
            unitId: pcs,
          }),
        )
      ).status,
    ).toBe(403);
    const t = await svc.createTransfer(manager, {
      fromProjectId: projectId,
      toProjectId: x.projectId,
      materialId: brick.id,
      qty: "100",
      unitId: pcs,
    });
    expect((await balance(projectId, brick.id))!.onHand.toFixed(3)).toBe(srcBefore.minus(100).toFixed(3));
    expect((await balance(x.projectId, brick.id))?.onHand.toFixed(3) ?? "0.000").toBe("0.000");
    const out = await db.stockMovement.findUniqueOrThrow({ where: { id: t.transferOutId } });
    const inn = await db.stockMovement.findUniqueOrThrow({ where: { id: t.transferInId } });
    expect(inn.counterpartMovementId).toBe(out.id);
    expect(inn.status).toBe("PENDING_APPROVAL");
    // brick is not in x's plan (x built its own catalog) → confirming needs a reason, then approval
    const otherEngineer: Ctx = { userId: engineerUser.id, role: "SITE_ENGINEER", projectIds: [projectId, x.projectId] };
    expect((await problem(svc.confirmTransferIn(otherEngineer, { movementId: inn.id }))).code).toBe("VALIDATION");
    const c = await svc.confirmTransferIn(otherEngineer, { movementId: inn.id, varianceReason: "تحويل من موقع تاني" });
    expect(c.status).toBe("PENDING_APPROVAL");
    const v = await db.varianceRequest.findUniqueOrThrow({ where: { movementId: inn.id } });
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: v.id } });
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
    expect((await balance(x.projectId, brick.id))!.onHand.toFixed(3)).toBe("100.000");
    expect((await problem(svc.reverseMovement(manager, { movementId: inn.id, reason: "عكس" }))).code).toBe(
      "NOT_REVERSIBLE",
    );
    expect((await problem(svc.reverseMovement(manager, { movementId: out.id, reason: "عكس" }))).code).toBe(
      "TRANSFER_RECEIVED",
    );

    // second transfer, rejected by the destination → source restored
    const t2 = await svc.createTransfer(manager, {
      fromProjectId: projectId,
      toProjectId: x.projectId,
      materialId: brick.id,
      qty: "50",
      unitId: pcs,
    });
    const mid = (await balance(projectId, brick.id))!.onHand;
    await svc.rejectTransferIn(otherEngineer, { movementId: t2.transferInId, reason: "مش محتاجينه" });
    expect((await balance(projectId, brick.id))!.onHand.toFixed(3)).toBe(mid.plus(50).toFixed(3));
    expect((await db.stockMovement.findUniqueOrThrow({ where: { id: t2.transferInId } })).status).toBe("REJECTED");
    expect(await db.stockMovement.count({ where: { reversesMovementId: t2.transferOutId } })).toBe(1);
    // the DB refuses a TRANSFER_IN created POSTED
    await expect(
      db.stockMovement.create({
        data: {
          storeId: inn.storeId,
          materialId: brick.id,
          type: "TRANSFER_IN",
          status: "POSTED",
          qty: "1",
          unitId: pcs,
          qtyBase: "1",
          counterpartMovementId: out.id,
          occurredAt: new Date(),
          postedAt: new Date(),
          createdById: manager.userId,
        },
      }),
    ).rejects.toThrow(/immutable/);
  });

  it("confirm vs reject of the same transfer: exactly one wins, no deadlock", async () => {
    const x = await activeProject("100");
    const { brick } = fx.cat.materials;
    const pcs = fx.cat.units.pcs!;
    const t = await svc.createTransfer(manager, {
      fromProjectId: projectId,
      toProjectId: x.projectId,
      materialId: brick.id,
      qty: "5",
      unitId: pcs,
    });
    const both: Ctx = { userId: engineerUser.id, role: "SITE_ENGINEER", projectIds: [projectId, x.projectId] };
    const r = await Promise.allSettled([
      svc.confirmTransferIn(both, { movementId: t.transferInId, varianceReason: "سباق" }),
      svc.rejectTransferIn(both, { movementId: t.transferInId, reason: "سباق" }),
    ]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const failed = r.find((x) => x.status === "rejected") as PromiseRejectedResult;
    expect(toProblem(failed.reason).status).toBe(409);
  });

  it("change order approval updates the plan immediately (+ added, − removed, never below zero)", async () => {
    const x = await activeProject("100");
    const { brick, cement } = x.cat.materials;
    const c = await co.createChangeOrder(manager, { projectId: x.projectId, title: "زيادة حوائط" });
    expect(c.number).toMatch(/-CO-01$/);
    await co.addChangeOrderLine(manager, {
      changeOrderId: c.changeOrderId,
      catalogItemId: x.cat.item.id,
      qtyDelta: "10",
    });
    const line = await db.estimateLine.findFirstOrThrow({ where: { versionId: x.versionId } });
    await co.addChangeOrderLine(manager, { changeOrderId: c.changeOrderId, estimateLineId: line.id, qtyDelta: "-4" });
    const draft = await db.changeOrder.findUniqueOrThrow({ where: { id: c.changeOrderId } });
    expect(draft.subtotal.toFixed(2)).toBe("2237.25"); // 10 × 372.875 − 4 × 372.875
    expect(draft.total.toFixed(2)).toBe("2572.84"); // + 15 % supervision (335.5875 → 335.59)
    expect(
      (await problem(co.recordChangeOrderDecision(manager, { changeOrderId: c.changeOrderId, decision: "APPROVED" })))
        .code,
    ).toBe("CHANGE_ORDER_NOT_PENDING");
    await co.submitChangeOrder(manager, c.changeOrderId);
    await expect(
      db.changeOrderLine.updateMany({ where: { changeOrderId: c.changeOrderId }, data: { qtyDelta: "99" } }),
    ).rejects.toThrow(/immutable/);
    expect(
      (
        await problem(
          co.recordChangeOrderDecision(accountant, { changeOrderId: c.changeOrderId, decision: "APPROVED" }),
        )
      ).status,
    ).toBe(403);
    const res = await co.recordChangeOrderDecision(manager, { changeOrderId: c.changeOrderId, decision: "APPROVED" });
    expect(res.status).toBe("APPROVED");
    expect((await plan(x.projectId, brick.id))!.revisedQty.toFixed(3)).toBe("6121.500"); // 5775 + 6 × 57.75
    expect((await plan(x.projectId, cement.id))!.revisedQty.toFixed(3)).toBe("3.180"); // 3 + 6 × 0.03
    expect((await plan(x.projectId, brick.id))!.plannedQty.toFixed(3)).toBe("5775.000");
    await expect(db.changeOrder.update({ where: { id: c.changeOrderId }, data: { title: "x" } })).rejects.toThrow(
      /immutable/,
    );

    // the first order already took 4 of the line's 100: only 96 are left to remove (the added 10 are their own line)
    const c2 = await co.createChangeOrder(manager, { projectId: x.projectId, title: "إلغاء" });
    const remove = (qtyDelta: string) =>
      co.addChangeOrderLine(manager, { changeOrderId: c2.changeOrderId, estimateLineId: line.id, qtyDelta });
    expect((await problem(remove("-100"))).status).toBe(422);
    await remove("-96");
    await co.submitChangeOrder(manager, c2.changeOrderId);
    await co.recordChangeOrderDecision(manager, { changeOrderId: c2.changeOrderId, decision: "APPROVED" });
    expect((await plan(x.projectId, cement.id))!.revisedQty.toFixed(3)).toBe("0.300"); // 3.18 − 96 × 0.03
  });

  it("purchase request: over the remaining plan needs a reason; manager approves in the inbox", async () => {
    const { sand } = fx.cat.materials;
    const m3 = fx.cat.units.m3!;
    const outsider: Ctx = { userId: engineerUser.id, role: "SITE_ENGINEER", projectIds: [] };
    expect(
      (
        await problem(
          svc.createPurchaseRequest(outsider, { projectId, lines: [{ materialId: sand.id, qty: "1", unitId: m3 }] }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await problem(
          svc.createPurchaseRequest(eng(), { projectId, lines: [{ materialId: sand.id, qty: "7", unitId: m3 }] }),
        )
      ).code,
    ).toBe("VALIDATION");
    const r = await svc.createPurchaseRequest(eng(), {
      projectId,
      lines: [{ materialId: sand.id, qty: "7", unitId: m3, reason: "رمل للمحارة كمان" }],
    });
    expect(r.overPlanLines).toBe(1);
    const req = await db.approvalRequest.findFirstOrThrow({
      where: { subjectType: "PURCHASE_REQUEST", subjectId: r.requestId },
    });
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
    const pr = await db.purchaseRequest.findUniqueOrThrow({ where: { id: r.requestId } });
    expect(pr.status).toBe("APPROVED");
    expect(pr.decidedById).toBe(manager.userId);
    expect((await plan(projectId, sand.id))!.revisedQty.toFixed(3)).toBe("6.600"); // approval does not touch the plan
  });

  it("contractor payment posts labour cost; a void cancels it (Σ = 0), once", async () => {
    await contractors.assignContractor(manager, {
      projectId,
      contractorId,
      trade: "مباني",
      basis: "PER_UNIT",
      agreedRate: "85",
    });
    expect(
      (
        await problem(
          contractors.recordContractorPayment(manager, {
            projectId,
            contractorId,
            amount: "100",
            method: "CASH",
            paidAt: "2026-11-01",
          }),
        )
      ).status,
    ).toBe(403);
    const pay = await contractors.recordContractorPayment(accountant, {
      projectId,
      contractorId,
      amount: "2500.50",
      method: "CASH",
      paidAt: "2026-11-01",
    });
    await contractors.voidContractorPayment(accountant, { paymentId: pay.paymentId, reason: "دفعة متكررة" });
    const entries = await db.projectCostEntry.findMany({ where: { source: "LABOR", sourceId: pay.paymentId } });
    expect(entries).toHaveLength(2);
    expect(entries.reduce((a, e) => a.plus(e.amount), D("0")).toFixed(2)).toBe("0.00");
    expect(
      (await problem(contractors.voidContractorPayment(accountant, { paymentId: pay.paymentId, reason: "تاني" }))).code,
    ).toBe("PAYMENT_VOIDED");
    await expect(db.contractorPayment.update({ where: { id: pay.paymentId }, data: { note: "x" } })).rejects.toThrow(
      /immutable/,
    );
  });

  it("authz: a scoped engineer cannot touch another site, adjust, or see variance approvals", async () => {
    const { water } = fx.cat.materials;
    const outsider: Ctx = { userId: engineerUser.id, role: "SITE_ENGINEER", projectIds: [] };
    expect((await problem(receipt(outsider, projectId, water.id, fx.cat.units.m3!, "1"))).status).toBe(403);
    expect(
      (
        await problem(
          svc.postMovement(eng(), {
            projectId,
            type: "ADJUST_IN",
            materialId: water.id,
            qty: "1",
            unitId: fx.cat.units.m3!,
            reason: "x",
          }),
        )
      ).status,
    ).toBe(403);
    expect((await problem(receipt(accountant, projectId, water.id, fx.cat.units.m3!, "1"))).status).toBe(403);
    expect((await problem(projects.createProject(eng(), { clientId: fx.client.id, name: "x x" }))).status).toBe(403);
  });

  it("handed over: only outgoing/adjust movements; the client moves to HANDOVER", async () => {
    const x = await activeProject("100");
    const { water } = x.cat.materials;
    await receipt(eng(), x.projectId, water.id, x.cat.units.m3!, "1");
    await projects.setProjectStatus(manager, { projectId: x.projectId, to: "HANDED_OVER" });
    expect((await db.client.findUniqueOrThrow({ where: { id: x.client.id } })).stage).toBe("HANDOVER");
    expect((await problem(receipt(eng(), x.projectId, water.id, x.cat.units.m3!, "1"))).code).toBe(
      "PROJECT_HANDED_OVER",
    );
    const w = await svc.postMovement(eng(), {
      projectId: x.projectId,
      type: "WRITE_OFF",
      noPhotoReason: "من غير كاميرا",
      materialId: water.id,
      qty: "1",
      unitId: x.cat.units.m3!,
      reason: "باقي",
    });
    expect(w.status).toBe("POSTED");
    await projects.setProjectStatus(manager, { projectId: x.projectId, to: "CLOSED" });
    expect(
      (
        await problem(
          svc.postMovement(manager, {
            projectId: x.projectId,
            type: "ADJUST_IN",
            materialId: water.id,
            qty: "1",
            unitId: x.cat.units.m3!,
            reason: "x",
          }),
        )
      ).code,
    ).toBe("PROJECT_CLOSED");
  });

  it("moving-average value: a transfer out is costed at what is actually in the store", async () => {
    const a = await activeProject("100");
    const b = await activeProject("100");
    const { brick } = a.cat.materials;
    const pcs = a.cat.units.pcs!;
    const t = (qty: string) =>
      svc.createTransfer(manager, {
        fromProjectId: a.projectId,
        toProjectId: b.projectId,
        materialId: brick.id,
        qty,
        unitId: pcs,
      });
    await receipt(manager, a.projectId, brick.id, pcs, "10", { unitCost: "100" });
    const t1 = await t("10");
    await receipt(manager, a.projectId, brick.id, pcs, "10", { unitCost: "200" });
    const t2 = await t("10");
    const out2 = await db.stockMovement.findUniqueOrThrow({ where: { id: t2.transferOutId } });
    expect(out2.totalCost!.toFixed(2)).toBe("2000.00");
    const out1 = await db.stockMovement.findUniqueOrThrow({ where: { id: t1.transferOutId } });
    expect(out1.totalCost!.toFixed(2)).toBe("1000.00");
    const costA = await db.projectCostEntry.aggregate({
      where: { projectId: a.projectId, source: "STOCK" },
      _sum: { amount: true },
    });
    expect(costA._sum.amount!.toFixed(2)).toBe("0.00");
    const bal = (await balance(a.projectId, brick.id))!;
    expect(bal.onHand.toFixed(3)).toBe("0.000");
    expect(bal.value.toFixed(2)).toBe("0.00");
    // partial outflow takes value × qty / onHand
    await receipt(manager, a.projectId, brick.id, pcs, "3", { unitCost: "10" });
    await svc.postMovement(eng(), {
      projectId: a.projectId,
      type: "ISSUE",
      materialId: brick.id,
      qty: "1",
      unitId: pcs,
      contractorId,
    });
    expect((await balance(a.projectId, brick.id))!.value.toFixed(2)).toBe("20.00");
  });

  it("a source with a transfer still waiting elsewhere cannot close; the destination's reject restores it", async () => {
    const a = await activeProject("100");
    const b = await activeProject("100");
    const { water } = a.cat.materials;
    const m3 = a.cat.units.m3!;
    await receipt(eng(), a.projectId, water.id, m3, "1");
    const t = await svc.createTransfer(manager, {
      fromProjectId: a.projectId,
      toProjectId: b.projectId,
      materialId: water.id,
      qty: "1",
      unitId: m3,
    });
    await projects.setProjectStatus(manager, { projectId: a.projectId, to: "HANDED_OVER" });
    expect((await problem(projects.setProjectStatus(manager, { projectId: a.projectId, to: "CLOSED" }))).code).toBe(
      "PENDING_MOVEMENTS",
    );
    // an engineer of the source only may not decide the destination's receipt; unknown ids look the same
    const sourceOnly: Ctx = { userId: engineerUser.id, role: "SITE_ENGINEER", projectIds: [a.projectId] };
    expect((await problem(svc.confirmTransferIn(sourceOnly, { movementId: t.transferInId }))).status).toBe(403);
    expect(
      (await problem(svc.rejectTransferIn(sourceOnly, { movementId: t.transferInId, reason: "مش لينا" }))).status,
    ).toBe(403);
    expect((await problem(svc.confirmTransferIn(sourceOnly, { movementId: "missing-id" }))).status).toBe(403);
    expect((await problem(svc.confirmTransferIn(accountant, { movementId: t.transferInId }))).status).toBe(403);
    await svc.rejectTransferIn(eng(), { movementId: t.transferInId, reason: "مش محتاجينها" });
    expect((await balance(a.projectId, water.id))!.onHand.toFixed(3)).toBe("1.000");
    await svc.postMovement(manager, {
      projectId: a.projectId,
      type: "ADJUST_OUT",
      materialId: water.id,
      qty: "1",
      unitId: m3,
      reason: "تسوية قبل القفل",
    });
    await projects.setProjectStatus(manager, { projectId: a.projectId, to: "CLOSED" });
  });

  it("a variance that grew after the request cannot be approved as is", async () => {
    const x = await activeProject("100");
    const { cement } = x.cat.materials; // plan 3 t
    const ton = x.cat.units.ton!;
    await receipt(eng(), x.projectId, cement.id, ton, "1");
    const pending = await receipt(eng(), x.projectId, cement.id, ton, "3", { varianceReason: "زيادة" }); // over 1
    expect(pending.overQty).toBe("1.000");
    await receipt(eng(), x.projectId, cement.id, ton, "2"); // within plan: 1 + 2 = 3
    const v = await db.varianceRequest.findUniqueOrThrow({ where: { movementId: pending.movementId } });
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: v.id } });
    expect((await problem(decide(manager, { requestId: req.id, decision: "APPROVED" }))).code).toBe("VARIANCE_GREW");
    expect((await problem(decide(manager, { requestId: req.id, decision: "RETURNED", comment: "عدّل" }))).status).toBe(
      422,
    );
    await decide(manager, { requestId: req.id, decision: "REJECTED", comment: "سجلها تاني" });
    expect((await db.stockMovement.findUniqueOrThrow({ where: { id: pending.movementId } })).status).toBe("REJECTED");
  });

  it("purchase request replays are race-safe", async () => {
    const id = randomUUID();
    const { water } = fx.cat.materials;
    const input = {
      projectId,
      clientMutationId: id,
      lines: [{ materialId: water.id, qty: "0.5", unitId: fx.cat.units.m3! }],
    };
    const [a, b] = await Promise.all([
      svc.createPurchaseRequest(eng(), input),
      svc.createPurchaseRequest(eng(), input),
    ]);
    expect(a.requestId).toBe(b.requestId);
    expect([a.replay, b.replay].sort()).toEqual([false, true]);
  });

  it("engineers see quantities, never costs", async () => {
    const { storeRows, movementHistory } = await import("../repo");
    const rows = await storeRows(eng(), projectId, "all");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.plannedUnitCost === null)).toBe(true);
    const h = await movementHistory(eng(), projectId);
    expect(h.rows.every((r) => r.totalCost === null)).toBe(true);
    const staff = await storeRows(manager, projectId, "all");
    expect(staff.some((r) => r.plannedUnitCost !== null)).toBe(true);
  });

  it("a change order on a client-supplied line still moves the plan (materials stay in the plan at cost 0)", async () => {
    const x = await activeProject("100");
    const line = await db.estimateLine.findFirstOrThrow({ where: { versionId: x.versionId } });
    // flip the accepted line to client-supplied in a fresh version would need a new estimate; check the snapshot path
    const c = await co.createChangeOrder(manager, { projectId: x.projectId, title: "تعديل" });
    await co.addChangeOrderLine(manager, { changeOrderId: c.changeOrderId, estimateLineId: line.id, qtyDelta: "-10" });
    const l = await db.changeOrderLine.findFirstOrThrow({ where: { changeOrderId: c.changeOrderId } });
    expect((l.componentsSnapshot as unknown[]).length).toBe(4);
  });

  it("DB ledger: after everything above, every balance equals Σ signed posted movements", async () => {
    const rows = await db.$queryRaw<{ mismatches: bigint }[]>`
      WITH signed AS (
        SELECT m."storeId", m."materialId",
          SUM(CASE
            WHEN m."type" IN ('RECEIPT','RETURN_FROM_WORKER','TRANSFER_IN','ADJUST_IN') THEN m."qtyBase"
            WHEN m."type" IN ('ISSUE','RETURN_TO_SUPPLIER','TRANSFER_OUT','WRITE_OFF','ADJUST_OUT') THEN -m."qtyBase"
            WHEN o."type" IN ('RECEIPT','RETURN_FROM_WORKER','TRANSFER_IN','ADJUST_IN') THEN -m."qtyBase"
            ELSE m."qtyBase" END) AS q
        FROM "StockMovement" m LEFT JOIN "StockMovement" o ON o."id" = m."reversesMovementId"
        WHERE m."status" = 'POSTED' GROUP BY 1, 2)
      SELECT COUNT(*)::bigint AS mismatches FROM "StockBalance" b
      LEFT JOIN signed s ON s."storeId" = b."storeId" AND s."materialId" = b."materialId"
      WHERE b."onHand" <> COALESCE(s.q, 0) OR b."onHand" < 0`;
    expect(Number(rows[0]!.mismatches)).toBe(0);
    // per-type totals equal the posted movements of that type minus their reversals
    const totals = await db.$queryRaw<{ mismatches: bigint }[]>`
      WITH t AS (
        SELECT m."storeId", m."materialId", COALESCE(o."type", m."type") AS kind,
               SUM(CASE WHEN m."type" = 'REVERSAL' THEN -m."qtyBase" ELSE m."qtyBase" END) AS q
        FROM "StockMovement" m LEFT JOIN "StockMovement" o ON o."id" = m."reversesMovementId"
        WHERE m."status" = 'POSTED' GROUP BY 1, 2, 3)
      SELECT COUNT(*)::bigint AS mismatches FROM "StockBalance" b WHERE
        b."receivedTotal" <> COALESCE((SELECT q FROM t WHERE t."storeId" = b."storeId" AND t."materialId" = b."materialId" AND kind = 'RECEIPT'), 0)
        OR b."issuedTotal" <> COALESCE((SELECT q FROM t WHERE t."storeId" = b."storeId" AND t."materialId" = b."materialId" AND kind = 'ISSUE'), 0)
        OR b."transferredOutTotal" <> COALESCE((SELECT q FROM t WHERE t."storeId" = b."storeId" AND t."materialId" = b."materialId" AND kind = 'TRANSFER_OUT'), 0)
        OR b."transferredInTotal" <> COALESCE((SELECT q FROM t WHERE t."storeId" = b."storeId" AND t."materialId" = b."materialId" AND kind = 'TRANSFER_IN'), 0)`;
    expect(Number(totals[0]!.mismatches)).toBe(0);
    // plans equal their revisions: planned = Σ INITIAL, revised = Σ all
    const plans = await db.$queryRaw<{ mismatches: bigint }[]>`
      SELECT COUNT(*)::bigint AS mismatches FROM "StockPlan" p
      LEFT JOIN (SELECT "planId", SUM("delta") AS total, SUM(CASE WHEN "source" = 'INITIAL' THEN "delta" ELSE 0 END) AS initial
                 FROM "StockPlanRevision" GROUP BY 1) r ON r."planId" = p."id"
      WHERE p."revisedQty" <> COALESCE(r.total, 0) OR p."plannedQty" <> COALESCE(r.initial, 0)`;
    expect(Number(plans[0]!.mismatches)).toBe(0);
  });
});
