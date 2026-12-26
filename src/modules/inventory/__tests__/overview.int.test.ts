/**
 * The cross-site lists of /inventory (docs/modules/05-projects-inventory.md): purchase requests, transfers and
 * over-plan variances with status filters and counts, for owner, manager and storekeeper only.
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { decide } from "@/modules/approvals/service";
import * as projects from "@/modules/projects/service";
import { buildAcceptedVersion } from "@/test/fixtures/projects";
import { buildUser } from "@/test/fixtures/users";
import { inventoryCounts, inventoryRequests, inventoryTransfers, inventoryVariances } from "../overview";
import { movementHistory } from "../repo";
import * as svc from "../service";

const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return 200;
  } catch (e) {
    return toProblem(e).status;
  }
};

describe("/inventory lists across sites (real Postgres)", () => {
  let manager: Ctx;
  let engineer: Ctx;
  let keeper: Ctx;
  let a: Awaited<ReturnType<typeof activeProject>>;
  let b: Awaited<ReturnType<typeof activeProject>>;

  async function activeProject(engineerId: string) {
    const f = await buildAcceptedVersion(db, manager, { qty: "100" });
    const p = await projects.createProject(manager, { fromVersionId: f.versionId, lat: "30.1", lng: "31.6" });
    await projects.addMember(manager, { projectId: p.projectId, userId: engineerId, role: "SITE_ENGINEER" });
    await projects.setProjectStatus(manager, { projectId: p.projectId, to: "ACTIVE" });
    return { ...f, projectId: p.projectId };
  }

  beforeAll(async () => {
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    keeper = { userId: (await buildUser(db, { role: "STOREKEEPER" })).id, role: "STOREKEEPER" };
    a = await activeProject(eng.id);
    b = await activeProject(eng.id);
    engineer = { userId: eng.id, role: "SITE_ENGINEER", projectIds: [a.projectId] };

    const { water, brick } = a.cat.materials;
    const m3 = a.cat.units.m3!;
    const base = { projectId: a.projectId, clientSupplied: true, noPhotoReason: "مفيش كاميرا" };
    await svc.postMovement(manager, { ...base, type: "RECEIPT", materialId: water.id, qty: "1", unitId: m3 });
    // over plan: waits for a variance decision
    await svc.postMovement(manager, {
      ...base,
      type: "RECEIPT",
      materialId: water.id,
      qty: "500",
      unitId: m3,
      varianceReason: "دفعة كبيرة",
    });
    await svc.createTransfer(keeper, {
      fromProjectId: a.projectId,
      toProjectId: b.projectId,
      materialId: water.id,
      qty: "0.5",
      unitId: m3,
      clientMutationId: randomUUID(),
    });
    const ask = (qty: string) =>
      svc.createPurchaseRequest(engineer, {
        projectId: a.projectId,
        lines: [{ materialId: brick.id, qty, unitId: a.cat.units.pcs! }],
      });
    await ask("10");
    const second = await ask("20");
    const approval = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: second.requestId } });
    await decide(manager, { requestId: approval.id, decision: "RETURNED", comment: "قلل الكمية" });
  });

  it("counts what waits and filters each list by status, with where it happened", async () => {
    const counts = await inventoryCounts(keeper);
    expect(counts.requests).toMatchObject({ waiting: 1, returned: 1, approved: 0, all: 2 });
    expect(counts.transfers).toMatchObject({ waiting: 1, received: 0, rejected: 0, all: 1 });
    expect(counts.variances).toMatchObject({ waiting: 1, approved: 0, rejected: 0, all: 1 });

    const waiting = await inventoryRequests(keeper, { status: "waiting" });
    expect(waiting.total).toBe(1);
    expect(waiting.rows[0]).toMatchObject({ project: { id: a.projectId }, state: "waiting" });
    expect(waiting.rows[0]!.lines[0]).toMatchObject({ material: a.cat.materials.brick.nameAr, qty: "10.000" });
    const returned = await inventoryRequests(manager, { status: "returned" });
    expect(returned.rows[0]).toMatchObject({ state: "returned", decisionNote: "قلل الكمية" });
    expect((await inventoryRequests(manager, { status: "approved" })).rows).toHaveLength(0);
    expect((await inventoryRequests(manager, { status: "all" })).total).toBe(2);

    const transfers = await inventoryTransfers(keeper, { status: "waiting" });
    expect(transfers.rows[0]).toMatchObject({
      status: "PENDING_APPROVAL",
      qty: "0.500",
      to: { id: b.projectId },
      from: { id: a.projectId },
      held: false,
    });

    const variances = await inventoryVariances(keeper, { status: "waiting" });
    expect(variances.rows[0]).toMatchObject({ reason: "دفعة كبيرة", project: { id: a.projectId }, overCost: null });
    expect(variances.rows[0]!.movementReason).toContain("من غير صورة: مفيش كاميرا");
    expect((await inventoryVariances(manager, { status: "waiting" })).rows[0]!.overCost).toEqual(expect.any(String));
  });

  it("is closed to engineers", async () => {
    for (const read of [
      () => inventoryCounts(engineer),
      () => inventoryRequests(engineer, { status: "all" }),
      () => inventoryTransfers(engineer, { status: "all" }),
      () => inventoryVariances(engineer, { status: "all" }),
    ])
      expect(await status(read())).toBe(403);
  });

  it("keeps one material's history on its own", async () => {
    const { water, brick } = a.cat.materials;
    const all = await movementHistory(manager, a.projectId);
    const one = await movementHistory(manager, a.projectId, { materialId: water.id });
    expect(one.total).toBe(all.total);
    expect(new Set(one.rows.map((r) => r.materialId))).toEqual(new Set([water.id]));
    expect((await movementHistory(manager, a.projectId, { materialId: brick.id })).total).toBe(0);
  });
});
