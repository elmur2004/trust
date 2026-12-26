/**
 * Site store, field rules (docs/modules/05-projects-inventory.md): photo of the goods or damage, the in-app signature,
 * idempotent transfers, receiving against an approved request, requests (returned, withdrawn) and notification links.
 */
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { GET as storeGet } from "@/app/api/v1/field/projects/[projectId]/store/route";
import { POST as transferPost } from "@/app/api/v1/field/stock/transfers/route";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { listInbox } from "@/modules/approvals/repo";
import { decide } from "@/modules/approvals/service";
import { uploadImage } from "@/modules/media/service";
import * as projects from "@/modules/projects/service";
import { BASE, signIn } from "@/test/auth";
import { buildAcceptedVersion } from "@/test/fixtures/projects";
import { buildUser, TEST_PASSWORD } from "@/test/fixtures/users";
import { asRequest } from "@/test/next-headers";
import { materialOptions, movementHistory, purchaseRequests } from "../repo";
import * as svc from "../service";

const problem = async (p: Promise<unknown>) => {
  try {
    await p;
    return { status: 200, code: "OK", field: undefined as string | undefined };
  } catch (e) {
    const x = toProblem(e);
    const details = x.body.details as { message?: string }[] | undefined;
    return { status: x.status, code: x.body.code, field: Array.isArray(details) ? details[0]?.message : undefined };
  }
};

describe("site store: evidence, transfers, requests (real Postgres)", () => {
  let manager: Ctx;
  let engineer: Ctx;
  let keeper: Ctx;
  let engineerName: string;
  let keeperName: string;
  let supplierId: string;
  let contractorId: string;
  let png: Buffer;
  let a: Awaited<ReturnType<typeof activeProject>>;
  let b: Awaited<ReturnType<typeof activeProject>>;

  async function activeProject(members: { userId: string; role: "SITE_ENGINEER" | "STOREKEEPER" }[]) {
    const f = await buildAcceptedVersion(db, manager, { qty: "100" });
    const p = await projects.createProject(manager, { fromVersionId: f.versionId, lat: "30.1", lng: "31.6" });
    for (const m of members) await projects.addMember(manager, { projectId: p.projectId, ...m });
    await projects.setProjectStatus(manager, { projectId: p.projectId, to: "ACTIVE" });
    return { ...f, projectId: p.projectId };
  }

  const asset = async (ctx: Ctx, projectId: string, kind: "RECEIPT" | "SIGNATURE" = "RECEIPT") => {
    const clientMutationId = randomUUID();
    const r = await uploadImage(ctx, { data: png, mime: "image/png", kind, projectId, clientMutationId });
    return { id: r.mediaId, clientMutationId };
  };

  const noPhoto = { noPhotoReason: "الكاميرا بايظة" };
  const receipt = (ctx: Ctx, projectId: string, materialId: string, unitId: string, qty: string, extra = {}) =>
    svc.postMovement(ctx, { projectId, type: "RECEIPT", materialId, qty, unitId, supplierId, ...extra });
  /** A receipt typed in the office: no signature, a written reason instead of the photo. */
  const stock = (projectId: string, materialId: string, unitId: string, qty: string) =>
    receipt(manager, projectId, materialId, unitId, qty, noPhoto);
  const balance = async (projectId: string, materialId: string) => {
    const store = await db.store.findFirstOrThrow({ where: { projectId } });
    const row = await db.stockBalance.findUnique({
      where: { storeId_materialId: { storeId: store.id, materialId } },
    });
    return row?.onHand.toFixed(3) ?? "0.000";
  };

  beforeAll(async () => {
    png = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#ffffff" } })
      .png()
      .toBuffer();
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    const sk = await buildUser(db, { role: "STOREKEEPER" });
    engineerName = eng.username;
    keeperName = sk.username;
    supplierId = (await db.supplier.create({ data: { name: `مورد ${randomUUID().slice(0, 5)}` } })).id;
    contractorId = (
      await db.contractor.create({ data: { name: `مقاول ${randomUUID().slice(0, 5)}`, trades: ["مباني"] } })
    ).id;
    a = await activeProject([{ userId: eng.id, role: "SITE_ENGINEER" }]);
    b = await activeProject([{ userId: eng.id, role: "SITE_ENGINEER" }]);
    engineer = { userId: eng.id, role: "SITE_ENGINEER", projectIds: [a.projectId, b.projectId] };
    keeper = { userId: sk.id, role: "STOREKEEPER" };
  });

  it("a receipt and a write-off need a photo or a written reason; the reason stays on the movement", async () => {
    const { water } = a.cat.materials;
    const m3 = a.cat.units.m3!;
    const none = await problem(receipt(manager, a.projectId, water.id, m3, "0.2"));
    expect(none).toMatchObject({ status: 422, field: "MOVEMENT_PHOTO_REQUIRED" });
    expect((await problem(receipt(manager, a.projectId, water.id, m3, "0.2", { noPhotoReason: "لا" }))).field).toBe(
      "MOVEMENT_PHOTO_REQUIRED",
    );
    const r = await receipt(manager, a.projectId, water.id, m3, "0.2", noPhoto);
    const row = await db.stockMovement.findUniqueOrThrow({ where: { id: r.movementId } });
    expect(row.reason).toContain("الكاميرا بايظة");
    const off = {
      projectId: a.projectId,
      type: "WRITE_OFF" as const,
      materialId: water.id,
      qty: "0.1",
      unitId: m3,
      reason: "تسريب",
    };
    expect((await problem(svc.postMovement(manager, off))).field).toBe("MOVEMENT_PHOTO_REQUIRED");
    const w = await svc.postMovement(manager, { ...off, noPhotoReason: "اترمى قبل التصوير" });
    expect((await db.stockMovement.findUniqueOrThrow({ where: { id: w.movementId } })).reason).toContain("تسريب");
  });

  it("links the photo to the movement: only an unlinked photo of the same site taken by the same person", async () => {
    const { water } = a.cat.materials;
    const m3 = a.cat.units.m3!;
    const mine = await asset(manager, a.projectId);
    const r = await receipt(manager, a.projectId, water.id, m3, "0.1", { photoAssetId: mine.id });
    expect((await db.mediaAsset.findUniqueOrThrow({ where: { id: mine.id } })).stockMovementId).toBe(r.movementId);
    const other = await asset(engineer, a.projectId);
    const elsewhere = await asset(manager, b.projectId);
    for (const photoAssetId of [mine.id, other.id, elsewhere.id, "nope"])
      expect((await problem(receipt(manager, a.projectId, water.id, m3, "0.1", { photoAssetId }))).field).toBe(
        "PHOTO_INVALID",
      );
    const missing = await problem(
      receipt(manager, a.projectId, water.id, m3, "0.1", { photoMutationId: randomUUID() }),
    );
    expect(missing.code).toBe("PHOTO_NOT_UPLOADED");
    const hist = await movementHistory(manager, a.projectId);
    expect(hist.rows.find((x) => x.id === r.movementId)!.photoIds).toEqual([mine.id]);
  });

  it("the engineer and the storekeeper sign what they receive and hand over; the office never does", async () => {
    const { brick } = a.cat.materials;
    const pcs = a.cat.units.pcs!;
    const photo = await asset(engineer, a.projectId);
    const unsigned = await problem(
      receipt(engineer, a.projectId, brick.id, pcs, "100", { photoMutationId: photo.clientMutationId }),
    );
    expect(unsigned).toMatchObject({ status: 422, field: "SIGNATURE_REQUIRED" });
    const sig = await asset(engineer, a.projectId, "SIGNATURE");
    const r = await receipt(engineer, a.projectId, brick.id, pcs, "100", {
      photoMutationId: photo.clientMutationId,
      signatureMutationId: sig.clientMutationId,
    });
    expect((await db.stockMovement.findUniqueOrThrow({ where: { id: r.movementId } })).signatureAssetId).toBe(sig.id);
    const issue = {
      projectId: a.projectId,
      type: "ISSUE" as const,
      materialId: brick.id,
      qty: "10",
      unitId: pcs,
      contractorId,
    };
    expect((await problem(svc.postMovement(engineer, issue))).field).toBe("SIGNATURE_REQUIRED");
    // one signature, one movement; a photo is not a signature; nobody signs with somebody else's
    const theirs = await asset(manager, a.projectId, "SIGNATURE");
    const plain = await asset(engineer, a.projectId);
    for (const signatureAssetId of [sig.id, theirs.id, plain.id])
      expect((await problem(svc.postMovement(engineer, { ...issue, signatureAssetId }))).field).toBe(
        "SIGNATURE_INVALID",
      );
    const second = await asset(engineer, a.projectId, "SIGNATURE");
    expect((await svc.postMovement(engineer, { ...issue, signatureAssetId: second.id })).status).toBe("POSTED");
    expect((await svc.postMovement(manager, issue)).status).toBe("POSTED");
    await db.setting.create({ data: { key: "inventory.requireSignature", value: false, updatedById: manager.userId } });
    expect((await svc.postMovement(engineer, issue)).status).toBe("POSTED");
    await db.setting.delete({ where: { key: "inventory.requireSignature" } });
  });

  it("an over-plan receipt shows its photo to the approver; a variance cannot be returned for changes", async () => {
    const { water } = a.cat.materials;
    const photo = await asset(manager, a.projectId);
    const r = await receipt(manager, a.projectId, water.id, a.cat.units.m3!, "50", {
      photoAssetId: photo.id,
      varianceReason: "دفعة واحدة",
    });
    expect(r.status).toBe("PENDING_APPROVAL");
    const v = await db.varianceRequest.findUniqueOrThrow({ where: { movementId: r.movementId } });
    const item = (await listInbox(manager)).find((i) => i.summary.includes(water.nameAr) && i.photoId === photo.id)!;
    expect(item).toBeTruthy();
    expect(item.canReturn).toBe(false);
    expect(item.href).toBe(`/projects/${a.projectId}/store?tab=movements`);
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: v.id, status: "PENDING" } });
    expect((await problem(decide(manager, { requestId: req.id, decision: "RETURNED", comment: "راجع" }))).field).toBe(
      "RETURN_NOT_ALLOWED",
    );
    await decide(manager, { requestId: req.id, decision: "REJECTED", comment: "الكمية غلط" });
    const hist = await movementHistory(engineer, a.projectId);
    const row = hist.rows.find((x) => x.id === r.movementId)!;
    expect(row.status).toBe("REJECTED");
    expect(row.variance?.note).toBe("الكمية غلط");
    expect(row.totalCost).toBeNull();
  });

  it("a returned purchase request goes back to the requester, who sends a corrected one or withdraws it", async () => {
    const { brick } = a.cat.materials;
    const pcs = a.cat.units.pcs!;
    const made = await svc.createPurchaseRequest(engineer, {
      projectId: a.projectId,
      lines: [{ materialId: brick.id, qty: "10", unitId: pcs }],
    });
    const open = () =>
      db.approvalRequest.findFirst({ where: { subjectId: made.requestId, status: "PENDING" }, select: { id: true } });
    const first = (await open())!;
    expect((await listInbox(manager)).find((i) => i.id === first.id)!.canReturn).toBe(true);
    await decide(manager, { requestId: first.id, decision: "RETURNED", comment: "قلل الكمية" });
    let mine = (await purchaseRequests(engineer, a.projectId)).find((r) => r.id === made.requestId)!;
    expect(mine).toMatchObject({ status: "PENDING", returned: true, decisionNote: "قلل الكمية", mine: true });
    expect(await open()).toBeNull();
    const note = await db.notification.findFirstOrThrow({
      where: { userId: engineer.userId, type: "approval.decided" },
      orderBy: { createdAt: "desc" },
    });
    expect(note.url).toBe(`/projects/${a.projectId}/store?tab=requests`);
    const again = {
      projectId: a.projectId,
      requestId: made.requestId,
      note: "عدلتها",
      lines: [{ materialId: brick.id, qty: "8", unitId: pcs }],
      clientMutationId: randomUUID(),
    };
    expect((await problem(svc.resubmitPurchaseRequest(keeper, again))).code).toBe("NOT_REQUESTER");
    // the returned request is closed (its header can never be edited) and the corrected one takes its place
    const sent = await svc.resubmitPurchaseRequest(engineer, again);
    expect(sent.replay).toBe(false);
    expect(await svc.resubmitPurchaseRequest(engineer, again)).toMatchObject({
      requestId: sent.requestId,
      replay: true,
    });
    const list = await purchaseRequests(engineer, a.projectId);
    expect(list.find((r) => r.id === made.requestId)).toMatchObject({ status: "CANCELLED", returned: false });
    mine = list.find((r) => r.id === sent.requestId)!;
    expect(mine).toMatchObject({ status: "PENDING", returned: false, decisionNote: null, note: "عدلتها" });
    expect(mine.lines.map((l) => l.qty)).toEqual(["8.000"]);
    expect(await db.approvalRequest.count({ where: { subjectId: sent.requestId, status: "PENDING" } })).toBe(1);
    const late = { ...again, requestId: sent.requestId, clientMutationId: randomUUID() };
    expect((await problem(svc.resubmitPurchaseRequest(engineer, late))).code).toBe("REQUEST_NOT_RETURNED");
  });

  it("the requester withdraws a pending request; the approval closes with it", async () => {
    const { brick } = a.cat.materials;
    const made = await svc.createPurchaseRequest(engineer, {
      projectId: a.projectId,
      lines: [{ materialId: brick.id, qty: "5", unitId: a.cat.units.pcs! }],
    });
    expect((await problem(svc.cancelPurchaseRequest(keeper, made.requestId))).code).toBe("NOT_REQUESTER");
    await svc.cancelPurchaseRequest(engineer, made.requestId);
    await svc.cancelPurchaseRequest(engineer, made.requestId); // a retry is not an error
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: made.requestId } });
    expect(req.status).toBe("CANCELLED");
    const audits = await db.auditLog.count({ where: { entityId: made.requestId, action: "purchase.decision" } });
    expect(audits).toBe(1);
  });

  it("receives against an approved request and shows received against requested until every line arrived", async () => {
    const { brick, sand } = a.cat.materials;
    const pcs = a.cat.units.pcs!;
    const m3 = a.cat.units.m3!;
    const made = await svc.createPurchaseRequest(engineer, {
      projectId: a.projectId,
      neededBy: "2027-01-05",
      lines: [
        { materialId: brick.id, qty: "20", unitId: pcs },
        { materialId: sand.id, qty: "2", unitId: m3 },
      ],
    });
    const against = (materialId: string, unitId: string, qty: string) =>
      receipt(manager, a.projectId, materialId, unitId, qty, { ...noPhoto, purchaseRequestId: made.requestId });
    expect((await problem(against(brick.id, pcs, "1"))).field).toBe("INVALID_REFERENCE"); // not approved yet
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: made.requestId, status: "PENDING" } });
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
    const get = async () => (await purchaseRequests(engineer, a.projectId)).find((r) => r.id === made.requestId)!;
    expect((await problem(against(a.cat.materials.water.id, m3, "0.1"))).field).toBe("NOT_IN_REQUEST");
    await against(brick.id, pcs, "15");
    let pr = await get();
    expect(pr.complete).toBe(false);
    expect(pr.lines.find((l) => l.materialId === brick.id)).toMatchObject({ received: "15.000", remaining: "5.000" });
    await against(brick.id, pcs, "5");
    await against(sand.id, m3, "2");
    pr = await get();
    expect(pr.complete).toBe(true);
    expect(pr.status).toBe("APPROVED");
  });

  it("asks a reason for two lines of one material that together pass the plan, or one outside it", async () => {
    const { sand } = b.cat.materials; // planned 6.6 m3
    const m3 = b.cat.units.m3!;
    const two = await problem(
      svc.createPurchaseRequest(engineer, {
        projectId: b.projectId,
        lines: [
          { materialId: sand.id, qty: "4", unitId: m3 },
          { materialId: sand.id, qty: "4", unitId: m3 },
        ],
      }),
    );
    expect(two.field).toBe("OVER_PLAN_REASON");
    const outside = await problem(
      svc.createPurchaseRequest(engineer, {
        projectId: b.projectId,
        lines: [{ materialId: a.cat.materials.water.id, qty: "1", unitId: a.cat.units.m3! }],
      }),
    );
    expect(outside.field).toBe("OVER_PLAN_REASON");
  });

  it("offers every plan material and every material the store holds, with what is on hand", async () => {
    const { water } = a.cat.materials;
    await stock(b.projectId, water.id, a.cat.units.m3!, "0.3").catch(() => null);
    const list = await materialOptions(keeper, b.projectId);
    expect(list.map((m) => m.id)).toContain(b.cat.materials.brick.id);
    expect(list.find((m) => m.id === b.cat.materials.brick.id)!.onHand).toBe("0.000");
    const found = await materialOptions(keeper, b.projectId, water.nameAr);
    expect(found.map((m) => m.id)).toContain(water.id);
  });

  it("a transfer sent twice moves the stock once; repeating a confirm or a refusal returns the state", async () => {
    const { brick } = a.cat.materials;
    const pcs = a.cat.units.pcs!;
    await stock(a.projectId, brick.id, pcs, "200");
    const before = await balance(a.projectId, brick.id);
    const input = {
      fromProjectId: a.projectId,
      toProjectId: b.projectId,
      materialId: brick.id,
      qty: "30",
      unitId: pcs,
      clientMutationId: randomUUID(),
    };
    const first = await svc.createTransfer(keeper, input);
    const second = await svc.createTransfer(keeper, input);
    expect(second).toMatchObject({
      transferOutId: first.transferOutId,
      transferInId: first.transferInId,
      replay: true,
    });
    expect(Number(before) - Number(await balance(a.projectId, brick.id))).toBe(30);
    expect((await problem(svc.createTransfer(manager, input))).code).toBe("DUPLICATE_MUTATION");

    const note = await db.notification.findFirstOrThrow({
      where: { userId: engineer.userId, type: "stock.transfer" },
      orderBy: { createdAt: "desc" },
    });
    expect(note.url).toBe(`/projects/${b.projectId}/store?tab=incoming`);

    // this brick is not in b's estimate, so receiving it there is a variance; the retry says where it stands
    const yes = { movementId: first.transferInId, varianceReason: "محتاجينه هنا" };
    expect((await svc.confirmTransferIn(engineer, yes)).status).toBe("PENDING_APPROVAL");
    expect((await svc.confirmTransferIn(engineer, yes)).status).toBe("PENDING_APPROVAL");
    expect((await problem(svc.confirmTransferIn(keeper, yes))).code).toBe("VARIANCE_PENDING");
    const v = await db.varianceRequest.findUniqueOrThrow({ where: { movementId: first.transferInId } });
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: v.id, status: "PENDING" } });
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
    expect((await svc.confirmTransferIn(engineer, yes)).status).toBe("POSTED");
    expect((await problem(svc.confirmTransferIn(keeper, yes))).code).toBe("MOVEMENT_NOT_PENDING");
    expect(await balance(b.projectId, brick.id)).toBe("30.000");

    const t2 = await svc.createTransfer(keeper, { ...input, clientMutationId: randomUUID() });
    const no = { movementId: t2.transferInId, reason: "ناقصة" };
    expect((await svc.rejectTransferIn(engineer, no)).status).toBe("REJECTED");
    expect((await svc.rejectTransferIn(engineer, no)).status).toBe("REJECTED");
    expect((await problem(svc.confirmTransferIn(engineer, { movementId: t2.transferInId }))).code).toBe(
      "MOVEMENT_NOT_PENDING",
    );
  });

  it("POST /api/v1/field/stock/transfers: storekeeper only, 201 then 200; the store feeds the phone's cache", async () => {
    const { brick } = a.cat.materials;
    const cookie = async (u: string) => (await signIn(u, TEST_PASSWORD)).cookie!;
    const body = JSON.stringify({
      fromProjectId: a.projectId,
      toProjectId: b.projectId,
      materialId: brick.id,
      qty: "1",
      unitId: a.cat.units.pcs!,
      clientMutationId: randomUUID(),
    });
    const post = async (who: string) => {
      asRequest(await cookie(who));
      return transferPost(new Request(`${BASE}/api/v1/field/stock/transfers`, { method: "POST", body }), {
        params: Promise.resolve({}),
      });
    };
    expect((await post(engineerName)).status).toBe(403);
    expect((await post(keeperName)).status).toBe(201);
    expect((await post(keeperName)).status).toBe(200);

    asRequest(await cookie(engineerName));
    const res = await storeGet(new Request(`${BASE}/api/v1/field/projects/${a.projectId}/store`), {
      params: Promise.resolve({ projectId: a.projectId }),
    });
    const { data } = (await res.json()) as {
      data: {
        materials: { id: string; units: unknown[] }[];
        movements: { totalCost: string | null }[];
        requests: unknown[];
        evidence: { photo: boolean; signature: boolean };
      };
    };
    expect(data.materials.some((m) => m.id === brick.id && m.units.length > 0)).toBe(true);
    expect(data.movements.length).toBeGreaterThan(0);
    expect(data.movements.every((m) => m.totalCost === null)).toBe(true);
    expect(data.evidence).toEqual({ photo: true, signature: true });
  });
});
