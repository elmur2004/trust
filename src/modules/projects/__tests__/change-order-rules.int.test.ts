/**
 * Change orders (docs/modules/05-projects-inventory.md): work can be taken out of an estimate line only while
 * there is some left, whichever order or edit asks for it, and an item with no price is never added at 0.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import * as est from "@/modules/estimates/service";
import * as co from "@/modules/projects/change-orders";
import * as projects from "@/modules/projects/service";
import { buildAcceptedVersion } from "@/test/fixtures/projects";
import { buildUser } from "@/test/fixtures/users";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    const x = toProblem(e);
    const issues = x.body.details as { message?: string }[] | { issues?: { message?: string }[] } | undefined;
    const first = Array.isArray(issues) ? issues[0] : issues?.issues?.[0];
    return first?.message ?? x.body.code;
  }
};

describe("change order rules (real Postgres)", () => {
  let manager: Ctx;

  /** A project from a fresh accepted version with one line of 100 m² at 372.875. */
  async function project() {
    const f = await buildAcceptedVersion(db, manager, { qty: "100" });
    const p = await projects.createProject(manager, { fromVersionId: f.versionId, lat: "30.1", lng: "31.6" });
    const line = await db.estimateLine.findFirstOrThrow({ where: { versionId: f.versionId } });
    return { ...f, projectId: p.projectId, lineId: line.id };
  }
  const order = async (projectId: string, title = "تعديل") =>
    (await co.createChangeOrder(manager, { projectId, title })).changeOrderId;
  const approve = async (changeOrderId: string) => {
    await co.submitChangeOrder(manager, changeOrderId);
    return co.recordChangeOrderDecision(manager, { changeOrderId, decision: "APPROVED" });
  };
  const total = async (id: string) => (await db.changeOrder.findUniqueOrThrow({ where: { id } })).total.toFixed(2);

  beforeAll(async () => {
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
  });

  it("editing a line cannot remove more than the estimate line has", async () => {
    const p = await project();
    const c = await order(p.projectId);
    const { lineId } = await co.addChangeOrderLine(manager, {
      changeOrderId: c,
      estimateLineId: p.lineId,
      qtyDelta: "-10",
    });
    expect(await total(c)).toBe("-4288.06"); // −10 × 372.875 = −3728.75, + 15 % supervision (−559.31)
    expect(await code(co.updateChangeOrderLine(manager, { lineId, qtyDelta: "-5000" }))).toBe("QTY_BELOW_ZERO");
    expect(await total(c)).toBe("-4288.06"); // nothing changed
    expect(await code(co.updateChangeOrderLine(manager, { lineId, qtyDelta: "-100" }))).toBe("OK");
    expect(await total(c)).toBe("-42880.63"); // the whole line: −37287.50 − 5593.13
  });

  it("two lines of one order cannot remove more than the line has between them", async () => {
    const p = await project();
    const c = await order(p.projectId);
    await co.addChangeOrderLine(manager, { changeOrderId: c, estimateLineId: p.lineId, qtyDelta: "-60" });
    expect(
      await code(co.addChangeOrderLine(manager, { changeOrderId: c, estimateLineId: p.lineId, qtyDelta: "-41" })),
    ).toBe("QTY_BELOW_ZERO");
    expect(
      await code(co.addChangeOrderLine(manager, { changeOrderId: c, estimateLineId: p.lineId, qtyDelta: "-40" })),
    ).toBe("OK");
  });

  it("what earlier approved orders removed is gone: the same work is never credited twice", async () => {
    const p = await project();
    const first = await order(p.projectId, "إلغاء جزء");
    await co.addChangeOrderLine(manager, { changeOrderId: first, estimateLineId: p.lineId, qtyDelta: "-60" });
    await approve(first);
    const second = await order(p.projectId, "إلغاء تاني");
    expect(
      await code(co.addChangeOrderLine(manager, { changeOrderId: second, estimateLineId: p.lineId, qtyDelta: "-41" })),
    ).toBe("QTY_BELOW_ZERO");
    await co.addChangeOrderLine(manager, { changeOrderId: second, estimateLineId: p.lineId, qtyDelta: "-40" });
    await approve(second);
    // an approved addition on the line gives room again
    const more = await order(p.projectId, "زيادة");
    await co.addChangeOrderLine(manager, { changeOrderId: more, estimateLineId: p.lineId, qtyDelta: "5" });
    await approve(more);
    const third = await order(p.projectId, "إلغاء تالت");
    expect(
      await code(co.addChangeOrderLine(manager, { changeOrderId: third, estimateLineId: p.lineId, qtyDelta: "-6" })),
    ).toBe("QTY_BELOW_ZERO");
    expect(
      await code(co.addChangeOrderLine(manager, { changeOrderId: third, estimateLineId: p.lineId, qtyDelta: "-5" })),
    ).toBe("OK");
  });

  it("two orders written side by side: the one decided second is refused when the work is already gone", async () => {
    const p = await project();
    const a = await order(p.projectId, "الأول");
    const b = await order(p.projectId, "التاني");
    await co.addChangeOrderLine(manager, { changeOrderId: a, estimateLineId: p.lineId, qtyDelta: "-60" });
    await co.addChangeOrderLine(manager, { changeOrderId: b, estimateLineId: p.lineId, qtyDelta: "-60" });
    // both are with the client before either is decided
    await co.submitChangeOrder(manager, a);
    await co.submitChangeOrder(manager, b);
    await co.recordChangeOrderDecision(manager, { changeOrderId: a, decision: "APPROVED" });
    expect(await code(co.recordChangeOrderDecision(manager, { changeOrderId: b, decision: "APPROVED" }))).toBe(
      "QTY_BELOW_ZERO",
    );
    expect((await db.changeOrder.findUniqueOrThrow({ where: { id: b } })).status).toBe("PENDING_CLIENT");
    // it can still be refused or cancelled
    expect(
      (
        await co.recordChangeOrderDecision(manager, {
          changeOrderId: b,
          decision: "REJECTED",
          rejectReason: "اتلغى قبل كده",
        })
      ).status,
    ).toBe("REJECTED");
  });

  it("an order that removes more than is there cannot be sent to the client", async () => {
    const p = await project();
    const c = await order(p.projectId);
    const add = await co.addChangeOrderLine(manager, { changeOrderId: c, estimateLineId: p.lineId, qtyDelta: "50" });
    await co.addChangeOrderLine(manager, { changeOrderId: c, estimateLineId: p.lineId, qtyDelta: "-130" });
    // the addition that made room for the removal is deleted: the draft now removes 130 of 100
    await co.deleteChangeOrderLine(manager, add.lineId);
    expect(await code(co.submitChangeOrder(manager, c))).toBe("QTY_BELOW_ZERO");
    expect((await db.changeOrder.findUniqueOrThrow({ where: { id: c } })).status).toBe("DRAFT");
  });

  it("two managers touching the same estimate line at once both get through", async () => {
    const p = await project();
    for (let round = 0; round < 8; round++) {
      const [a, b] = await Promise.all([order(p.projectId, "أمر أ"), order(p.projectId, "أمر ب")]);
      const done = await Promise.all(
        [a, b].map((c) =>
          code(co.addChangeOrderLine(manager, { changeOrderId: c!, estimateLineId: p.lineId, qtyDelta: "-1" })),
        ),
      );
      expect(done).toEqual(["OK", "OK"]);
    }
  });

  it("a catalog item with a missing price is refused unless a price is typed", async () => {
    const p = await project();
    // an item with its materials priced but no labour rate at all
    const item = await db.catalogItem.create({
      data: {
        nameAr: `تركيب كرانيش ${p.cat.tag}`,
        categoryId: p.cat.category.id,
        unitId: p.cat.units.m2!,
        searchKey: `كرانيش ${p.cat.tag}`,
        components: {
          create: [{ materialId: p.cat.materials.cement.id, qtyPerUnit: "0.01", wastePct: "0", sortOrder: 0 }],
        },
      },
    });
    const c = await order(p.projectId);
    const add = (unitPrice?: string) =>
      code(co.addChangeOrderLine(manager, { changeOrderId: c, catalogItemId: item.id, qtyDelta: "20", unitPrice }));
    expect(await add()).toBe("MISSING_PRICES");
    expect(await add("400")).toBe("OK");
    expect(await total(c)).toBe("9200.00"); // 20 × 400 + 15 %
  });
});

describe("estimate validity (real Postgres)", () => {
  it("a sent version past its validity date cannot be accepted (the nightly job may not have run yet)", async () => {
    const manager: Ctx = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    const f = await buildAcceptedVersion(db, manager);
    // a second estimate, sent and left to lapse
    const v = await db.estimateVersion.findUniqueOrThrow({ where: { id: f.versionId } });
    const e = await est.createEstimate(manager, {
      from: { kind: "blank" },
      title: "عرض قديم",
      regionId: v.regionId,
      clientId: f.client.id,
    });
    const { sectionId } = await est.addSection(manager, { versionId: e.versionId, titleAr: "مباني" });
    await est.addLine(manager, {
      versionId: e.versionId,
      sectionId,
      catalogItemId: f.cat.item.id,
      qty: "10",
      clientSuppliedMaterials: false,
    });
    await est.submitForReview(manager, e.versionId);
    const { decide } = await import("@/modules/approvals/service");
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: e.versionId, status: "PENDING" } });
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
    await est.sendVersion(manager, e.versionId);
    await db.$executeRaw`ALTER TABLE "EstimateVersion" DISABLE TRIGGER USER`;
    await db.estimateVersion.update({
      where: { id: e.versionId },
      data: { validUntil: new Date("2020-01-01T00:00:00Z") },
    });
    await db.$executeRaw`ALTER TABLE "EstimateVersion" ENABLE TRIGGER USER`;
    expect(await code(est.recordClientDecision(manager, { versionId: e.versionId, decision: "ACCEPTED" }))).toBe(
      "ESTIMATE_EXPIRED",
    );
    // a refusal can still be recorded
    expect(
      (await est.recordClientDecision(manager, { versionId: e.versionId, decision: "REJECTED", reason: "اتأخر" }))
        .status,
    ).toBe("REJECTED");
  });
});
