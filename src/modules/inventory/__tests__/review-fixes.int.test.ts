/**
 * Stores, rules found by the second review: a reversed over-plan receipt gives the plan back, a retry that overlaps the
 * first request is answered with its result, field roles never set a price, and no open purchase request falls off.
 */
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { decide } from "@/modules/approvals/service";
import { uploadImage } from "@/modules/media/service";
import * as projects from "@/modules/projects/service";
import { buildAcceptedVersion } from "@/test/fixtures/projects";
import { buildUser } from "@/test/fixtures/users";
import { purchaseRequests } from "../repo";
import * as svc from "../service";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return toProblem(e).body.code;
  }
};

describe("store review fixes (real Postgres)", () => {
  let manager: Ctx;
  let engineerId: string;
  let supplierId: string;
  let contractorId: string;
  let png: Buffer;

  async function site() {
    const f = await buildAcceptedVersion(db, manager, { qty: "100" });
    const p = await projects.createProject(manager, { fromVersionId: f.versionId, lat: "30.1", lng: "31.6" });
    await projects.addMember(manager, { projectId: p.projectId, userId: engineerId, role: "SITE_ENGINEER" });
    await projects.setProjectStatus(manager, { projectId: p.projectId, to: "ACTIVE" });
    const engineer: Ctx = { userId: engineerId, role: "SITE_ENGINEER", projectIds: [p.projectId] };
    return { projectId: p.projectId, cat: f.cat, engineer };
  }
  type Site = Awaited<ReturnType<typeof site>>;
  const receipt = (ctx: Ctx, projectId: string, materialId: string, unitId: string, qty: string, extra = {}) =>
    svc.postMovement(ctx, {
      projectId,
      type: "RECEIPT",
      materialId,
      qty,
      unitId,
      supplierId,
      noPhotoReason: "اختبار",
      ...extra,
    });
  const planQty = async (projectId: string, materialId: string) =>
    (
      await db.stockPlan.findUniqueOrThrow({ where: { projectId_materialId: { projectId, materialId } } })
    ).revisedQty.toFixed(3);
  const approve = async (movementId: string) => {
    const v = await db.varianceRequest.findUniqueOrThrow({ where: { movementId } });
    const req = await db.approvalRequest.findFirstOrThrow({
      where: { subjectType: "STOCK_VARIANCE", subjectId: v.id },
    });
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
  };
  const asset = async (ctx: Ctx, projectId: string, kind: "RECEIPT" | "SIGNATURE") => {
    const r = await uploadImage(ctx, { data: png, mime: "image/png", kind, projectId, clientMutationId: randomUUID() });
    return r.mediaId;
  };
  const movements = (projectId: string) => db.stockMovement.count({ where: { store: { projectId } } });

  beforeAll(async () => {
    png = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#ffffff" } })
      .png()
      .toBuffer();
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    engineerId = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
    supplierId = (await db.supplier.create({ data: { name: `مورد ${randomUUID().slice(0, 5)}` } })).id;
    contractorId = (
      await db.contractor.create({ data: { name: `مقاول ${randomUUID().slice(0, 5)}`, trades: ["مباني"] } })
    ).id;
  });

  it("reversing an approved over-plan receipt takes the plan back, so the same receipt needs the manager again", async () => {
    const s = await site();
    const { cement } = s.cat.materials;
    const ton = s.cat.units.ton!;
    const before = await planQty(s.projectId, cement.id); // 3 t
    const r = await receipt(manager, s.projectId, cement.id, ton, "5", { varianceReason: "غلطة في الكمية" });
    expect(r.status).toBe("PENDING_APPROVAL");
    await approve(r.movementId);
    expect(await planQty(s.projectId, cement.id)).toBe("5.000");

    await svc.reverseMovement(manager, { movementId: r.movementId, reason: "الكمية كانت ٠٫٥ مش ٥" });
    expect(await planQty(s.projectId, cement.id)).toBe(before);
    const log = await db.auditLog.findFirstOrThrow({
      where: { action: "stock.reverse" },
      orderBy: { at: "desc" },
    });
    expect((log.after as { planChange?: string }).planChange).toBe("-2.000");

    const again = await receipt(manager, s.projectId, cement.id, ton, "5", { varianceReason: "تاني" });
    expect(again).toMatchObject({ status: "PENDING_APPROVAL", overQty: "2.000" });
  });

  it("the plan never goes below zero when the excess is taken back", async () => {
    const s = await site();
    const extra = await db.material.create({
      data: { nameAr: `بلاط ${randomUUID().slice(0, 4)}`, baseUnitId: s.cat.units.m2! },
    });
    const r = await receipt(manager, s.projectId, extra.id, s.cat.units.m2!, "10", { varianceReason: "تعديل" });
    await approve(r.movementId);
    const plan = await db.stockPlan.findUniqueOrThrow({
      where: { projectId_materialId: { projectId: s.projectId, materialId: extra.id } },
    });
    // something else (a change order) took most of it back meanwhile
    await db.stockPlanRevision.create({
      data: {
        planId: plan.id,
        source: "CHANGE_ORDER",
        sourceId: randomUUID(),
        delta: "-7",
        createdById: manager.userId,
      },
    });
    await svc.reverseMovement(manager, { movementId: r.movementId, reason: "اتسجلت غلط" });
    expect(await planQty(s.projectId, extra.id)).toBe("0.000");
  });

  it("two identical receipts sent at once: one movement, the other answer is the same one as a replay", async () => {
    const s = await site();
    const { water } = s.cat.materials;
    const input = {
      projectId: s.projectId,
      type: "RECEIPT" as const,
      materialId: water.id,
      qty: "0.2",
      unitId: s.cat.units.m3!,
      supplierId,
      photoAssetId: await asset(s.engineer, s.projectId, "RECEIPT"),
      signatureAssetId: await asset(s.engineer, s.projectId, "SIGNATURE"),
      clientMutationId: randomUUID(),
    };
    const [x, y] = await Promise.all([svc.postMovement(s.engineer, input), svc.postMovement(s.engineer, input)]);
    expect(y.movementId).toBe(x.movementId);
    expect([x.replay, y.replay].sort()).toEqual([false, true]);
    expect(await movements(s.projectId)).toBe(1);
  });

  it("an issue and a transfer of the whole stock, each sent twice at once, happen once", async () => {
    const s = await site();
    const other = await site();
    const { brick } = s.cat.materials;
    const pcs = s.cat.units.pcs!;
    await receipt(manager, s.projectId, brick.id, pcs, "20");
    const issue = {
      projectId: s.projectId,
      type: "ISSUE" as const,
      materialId: brick.id,
      qty: "10",
      unitId: pcs,
      contractorId,
      clientMutationId: randomUUID(),
    };
    const whole = { ...issue, qty: "20", clientMutationId: randomUUID() };
    const [a, b] = await Promise.all([svc.postMovement(manager, whole), svc.postMovement(manager, whole)]);
    expect(b.movementId).toBe(a.movementId);
    expect([a.replay, b.replay].sort()).toEqual([false, true]);

    await receipt(manager, s.projectId, brick.id, pcs, "8");
    const transfer = {
      fromProjectId: s.projectId,
      toProjectId: other.projectId,
      materialId: brick.id,
      qty: "8",
      unitId: pcs,
      clientMutationId: randomUUID(),
    };
    const [c, d] = await Promise.all([svc.createTransfer(manager, transfer), svc.createTransfer(manager, transfer)]);
    expect(d.transferOutId).toBe(c.transferOutId);
    expect([c.replay, d.replay].sort()).toEqual([false, true]);
    expect(await movements(other.projectId)).toBe(1);
  });

  const requestLine = (s: Site) => ({ materialId: s.cat.materials.brick.id, qty: "5", unitId: s.cat.units.pcs! });
  const returnIt = async (requestId: string) => {
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: requestId, status: "PENDING" } });
    await decide(manager, { requestId: req.id, decision: "RETURNED", comment: "قلل الكمية" });
  };

  it("a corrected request sent twice at once is one new request", async () => {
    const s = await site();
    const pr = await svc.createPurchaseRequest(s.engineer, { projectId: s.projectId, lines: [requestLine(s)] });
    await returnIt(pr.requestId);
    const input = {
      projectId: s.projectId,
      requestId: pr.requestId,
      lines: [requestLine(s)],
      clientMutationId: randomUUID(),
    };
    const [x, y] = await Promise.all([
      svc.resubmitPurchaseRequest(s.engineer, input),
      svc.resubmitPurchaseRequest(s.engineer, input),
    ]);
    expect(y.requestId).toBe(x.requestId);
    expect([x.replay, y.replay].sort()).toEqual([false, true]);
    expect(await db.purchaseRequest.count({ where: { projectId: s.projectId } })).toBe(2);
  });

  it("a price sent by a field role is ignored; the office's price counts", async () => {
    const s = await site();
    const { cement } = s.cat.materials; // planned at 4,000 a ton
    const ton = s.cat.units.ton!;
    const sig = await asset(s.engineer, s.projectId, "SIGNATURE");
    const field = await receipt(s.engineer, s.projectId, cement.id, ton, "1", {
      unitCost: "9999",
      signatureAssetId: sig,
    });
    const office = await receipt(manager, s.projectId, cement.id, ton, "1", { unitCost: "4100" });
    const cost = async (id: string) =>
      (await db.stockMovement.findUniqueOrThrow({ where: { id } })).totalCost!.toFixed(2);
    expect(await cost(field.movementId)).toBe("4000.00");
    expect(await cost(office.movementId)).toBe("4100.00");
  });

  it("an open request is never pushed out of the list by newer ones; a field list keeps its own closed ones", async () => {
    const s = await site();
    const line = requestLine(s);
    const open = await svc.createPurchaseRequest(manager, { projectId: s.projectId, lines: [line] });
    const openReq = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: open.requestId } });
    await decide(manager, { requestId: openReq.id, decision: "APPROVED" });
    const waiting = await svc.createPurchaseRequest(manager, { projectId: s.projectId, lines: [line] });
    const mineClosed = await svc.createPurchaseRequest(s.engineer, { projectId: s.projectId, lines: [line] });
    await svc.cancelPurchaseRequest(s.engineer, mineClosed.requestId);
    for (let i = 0; i < 51; i++) {
      const r = await svc.createPurchaseRequest(manager, { projectId: s.projectId, lines: [line] });
      await svc.cancelPurchaseRequest(manager, r.requestId);
    }
    const all = (await purchaseRequests(manager, s.projectId)).map((r) => r.id);
    expect(all).toContain(open.requestId);
    expect(all).toContain(waiting.requestId);
    expect(all).toHaveLength(52); // two open + the newest 50 of the rest
    const field = (await purchaseRequests(s.engineer, s.projectId, { ownClosedOnly: true })).map((r) => r.id);
    expect(field.sort()).toEqual([open.requestId, waiting.requestId, mineClosed.requestId].sort());
    expect(await code(purchaseRequests({ userId: "x", role: "CLIENT", projectIds: [] }, s.projectId))).toBe(
      "FORBIDDEN",
    );
  });
});
