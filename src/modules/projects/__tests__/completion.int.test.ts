/**
 * Projects completion (docs/modules/05-projects-inventory.md): the client is on their project, a project made by
 * mistake is cancelled, work per contractor, receipts on contractor payments, change-order notices.
 */
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { todayCairo } from "@/lib/time";
import { createManualInvoice } from "@/modules/finance/payments";
import { issueInvoice } from "@/modules/finance/service";
import * as stock from "@/modules/inventory/service";
import { uploadFile } from "@/modules/media/service";
import * as co from "@/modules/projects/change-orders";
import * as contractors from "@/modules/projects/contractors";
import { syncClientMembership } from "@/modules/projects/membership";
import { acceptedVersionOptions, listProjects, projectOfVersion } from "@/modules/projects/repo";
import * as projects from "@/modules/projects/service";
import { projectContractors } from "@/modules/projects/work-repo";
import { createTask } from "@/modules/tasks/service";
import { createUser, setActive } from "@/modules/users/service";
import { buildBrickCatalog } from "@/test/fixtures/catalog";
import { buildAcceptedVersion } from "@/test/fixtures/projects";
import { buildProject, buildUser } from "@/test/fixtures/users";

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

let manager: Ctx;
let owner: Ctx;
let accountant: Ctx;

beforeAll(async () => {
  const mk = async (role: "MANAGER" | "OWNER" | "ACCOUNTANT"): Promise<Ctx> => ({
    userId: (await buildUser(db, { role })).id,
    role,
  });
  manager = await mk("MANAGER");
  owner = await mk("OWNER");
  accountant = await mk("ACCOUNTANT");
});

async function newClient() {
  const tag = randomUUID().slice(0, 8);
  return db.client.create({ data: { code: `CL-C-${tag}`, name: `عميل ${tag}`, phone: "01000000000" } });
}
async function portalAccount(clientId: string) {
  const username = `cl${randomUUID().slice(0, 8)}`;
  const { userId } = await createUser(accountant, { name: "حساب العميل", username, role: "CLIENT", clientId });
  return userId;
}
const manualProject = async (clientId: string) =>
  (await projects.createProject(manager, { clientId, name: `موقع ${randomUUID().slice(0, 6)}` })).projectId;
const clientMembers = (projectId: string) =>
  db.projectMember.findMany({ where: { projectId, role: "CLIENT" }, select: { userId: true } });

describe("the client is on their project", () => {
  it("a new project adds the client's portal account; a new account joins the client's projects", async () => {
    const client = await newClient();
    const first = await manualProject(client.id);
    expect(await clientMembers(first)).toEqual([]);
    const userId = await portalAccount(client.id);
    expect(await clientMembers(first)).toEqual([{ userId }]);
    const second = await manualProject(client.id);
    expect(await clientMembers(second)).toEqual([{ userId }]);
    // idempotent
    await db.$transaction((tx) => syncClientMembership(tx, client.id));
    expect(await clientMembers(second)).toEqual([{ userId }]);
  });

  it("re-activating an account puts it back, but never on a cancelled project", async () => {
    const client = await newClient();
    const userId = await portalAccount(client.id);
    const kept = await manualProject(client.id);
    const gone = await manualProject(client.id);
    await projects.cancelProject(manager, { projectId: gone, reason: "اتعمل مرتين" });
    await setActive(owner, { userId, active: false, reason: "وقف" });
    await db.projectMember.deleteMany({ where: { userId } });
    await setActive(owner, { userId, active: true, reason: "رجع" });
    expect(await clientMembers(kept)).toEqual([{ userId }]);
    expect(await clientMembers(gone)).toEqual([]);
  });
});

describe("cancel a planned project made by mistake", () => {
  it("cancels with a reason: milestones go, the estimate is free again, lists and the client lose it", async () => {
    const f = await buildAcceptedVersion(db, manager);
    await portalAccount(f.client.id);
    const { projectId } = await projects.createProject(manager, { fromVersionId: f.versionId });
    const engineer = await buildUser(db, { role: "SITE_ENGINEER" });
    await projects.addMember(manager, { projectId, userId: engineer.id, role: "SITE_ENGINEER" });
    const draft = await co.createChangeOrder(manager, { projectId, title: "مسودة" });
    expect(await db.paymentMilestone.count({ where: { projectId } })).toBe(2);
    const stage = (await db.client.findUniqueOrThrow({ where: { id: f.client.id } })).stage;

    expect(await code(projects.cancelProject(manager, { projectId, reason: " " }))).toBe("REASON_REQUIRED");
    expect(await code(projects.cancelProject(accountant, { projectId, reason: "غلط" }))).toBe("FORBIDDEN");
    expect(await code(projects.setProjectStatus(manager, { projectId, to: "CANCELLED" }))).toBe("STATUS_TRANSITION");

    await projects.cancelProject(manager, { projectId, reason: "اتعمل بالغلط" });
    const p = await db.project.findUniqueOrThrow({ where: { id: projectId } });
    expect(p.status).toBe("CANCELLED");
    expect(await db.paymentMilestone.count({ where: { projectId } })).toBe(0);
    expect((await db.changeOrder.findUniqueOrThrow({ where: { id: draft.changeOrderId } })).status).toBe("CANCELLED");
    expect(await db.projectMember.count({ where: { projectId } })).toBe(0);
    expect((await db.client.findUniqueOrThrow({ where: { id: f.client.id } })).stage).toBe(stage);
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: projectId, action: "project.cancel" } });
    expect(JSON.stringify(log.after)).toContain("اتعمل بالغلط");
    expect((await listProjects(manager)).map((x) => x.id)).not.toContain(projectId);
    expect((await listProjects(manager, { status: "CANCELLED" })).map((x) => x.id)).toContain(projectId);
    expect(await projectOfVersion(manager, f.versionId)).toBeNull();
    expect((await acceptedVersionOptions(manager)).map((v) => v.versionId)).toContain(f.versionId);
    // the estimate starts another project; the cancelled one stays cancelled
    const again = await projects.createProject(manager, { fromVersionId: f.versionId });
    expect((await projectOfVersion(manager, f.versionId))?.id).toBe(again.projectId);
    expect(await code(projects.cancelProject(manager, { projectId, reason: "تاني" }))).toBe("STATUS_TRANSITION");
  });

  it("is refused with an invoice, a purchase request, cost or stock, and once work started", async () => {
    const running = await buildProject(db);
    expect(await code(projects.cancelProject(manager, { projectId: running.project.id, reason: "غلط" }))).toBe(
      "STATUS_TRANSITION",
    );
    const client = await newClient();
    const invoiced = await manualProject(client.id);
    await db.invoice.create({
      data: {
        clientId: client.id,
        projectId: invoiced,
        subtotal: "100",
        total: "100",
        createdById: owner.userId,
        lines: { create: [{ description: "دفعة", qty: 1, unitPrice: "100", lineTotal: "100" }] },
      },
    });
    expect(await code(projects.cancelProject(manager, { projectId: invoiced, reason: "غلط" }))).toBe(
      "PROJECT_HAS_INVOICES",
    );
    const costed = await manualProject(client.id);
    await db.projectCostEntry.create({
      data: { projectId: costed, source: "OTHER", sourceId: "x", amount: "10", occurredAt: new Date() },
    });
    expect(await code(projects.cancelProject(manager, { projectId: costed, reason: "غلط" }))).toBe("PROJECT_HAS_COST");
    const asked = await manualProject(client.id);
    await db.purchaseRequest.create({ data: { projectId: asked, createdById: owner.userId } });
    expect(await code(projects.cancelProject(manager, { projectId: asked, reason: "غلط" }))).toBe(
      "PENDING_PURCHASE_REQUEST",
    );
  });

  it("is refused while a supplier's delivery is on it, even after the goods moved to another site", async () => {
    const client = await newClient();
    const wrong = await manualProject(client.id);
    const right = await manualProject(client.id);
    const cat = await buildBrickCatalog(db);
    const materialId = cat.materials.sand.id;
    for (const projectId of [wrong, right])
      await db.stockPlan.create({
        data: {
          projectId,
          materialId,
          plannedQty: "0",
          revisedQty: "0",
          revisions: { create: { source: "INITIAL", sourceId: projectId, delta: "100", createdById: owner.userId } },
        },
      });
    const supplierId = (await db.supplier.create({ data: { name: `مورد ${randomUUID().slice(0, 5)}` } })).id;
    const unitId = cat.units.m3!;
    const receipt = await stock.postMovement(manager, {
      projectId: wrong,
      type: "RECEIPT",
      materialId,
      qty: "10",
      unitId,
      supplierId,
      noPhotoReason: "اختبار",
    });
    const move = async (from: string, to: string) => {
      const t = await stock.createTransfer(manager, {
        fromProjectId: from,
        toProjectId: to,
        materialId,
        qty: "10",
        unitId,
      });
      await stock.confirmTransferIn(manager, { movementId: t.transferInId });
    };
    const cancel = () => code(projects.cancelProject(manager, { projectId: wrong, reason: "اتعمل بالغلط" }));
    expect(await cancel()).toBe("PROJECT_HAS_RECEIPTS");
    await move(wrong, right);
    // nothing on the shelf and no cost left, but the supplier's bill for this delivery has nowhere else to go
    expect(await cancel()).toBe("PROJECT_HAS_RECEIPTS");
    await expect(db.project.update({ where: { id: wrong }, data: { status: "CANCELLED" } })).rejects.toThrow(
      /immutable/,
    );
    await move(right, wrong);
    await stock.reverseMovement(manager, { movementId: receipt.movementId, reason: "اتسجل على مشروع غلط" });
    expect(await cancel()).toBe("OK");
  });

  it("its open tasks go with it", async () => {
    const client = await newClient();
    const projectId = await manualProject(client.id);
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    await projects.addMember(manager, { projectId, userId: eng.id, role: "SITE_ENGINEER" });
    const { taskId } = await createTask(manager, {
      projectId,
      assigneeId: eng.id,
      workDate: todayCairo(),
      title: "معاينة الموقع",
    });
    await projects.cancelProject(manager, { projectId, reason: "اتعمل بالغلط" });
    expect((await db.task.findUniqueOrThrow({ where: { id: taskId } })).status).toBe("CANCELLED");
    const row = await db.auditLog.findFirstOrThrow({ where: { action: "project.cancel", entityId: projectId } });
    expect(row.after).toMatchObject({ tasksCancelled: 1 });
  });
});

describe("work done by each contractor", () => {
  it("lists the accepted quantities per line with totals and the value at the agreed rate", async () => {
    const f = await buildAcceptedVersion(db, manager, { qty: "100" });
    const { projectId } = await projects.createProject(manager, { fromVersionId: f.versionId });
    const line = await db.estimateLine.findFirstOrThrow({ where: { versionId: f.versionId } });
    const contractor = await db.contractor.create({ data: { name: "مقاول مباني", trades: ["مباني"] } });
    await contractors.assignContractor(manager, {
      projectId,
      contractorId: contractor.id,
      trade: "مباني",
      basis: "PER_UNIT",
      agreedRate: "85.5",
    });
    for (const [day, qty, workers] of [
      ["2026-11-02", "10.5", 3],
      ["2026-11-03", "4", null],
    ] as const)
      await db.contractorWorkLog.create({
        data: {
          projectId,
          contractorId: contractor.id,
          workDate: new Date(`${day}T00:00:00Z`),
          estimateLineId: line.id,
          qtyDone: qty,
          workers,
          createdById: manager.userId,
        },
      });
    await contractors.recordContractorPayment(accountant, {
      projectId,
      contractorId: contractor.id,
      amount: "1000",
      method: "CASH",
      paidAt: "2026-11-05",
    });

    const [w] = (await projectContractors(manager, projectId)).work;
    expect(w!.contractor.id).toBe(contractor.id);
    expect(w!.rows.map((r) => [r.workDate, r.qty, r.workers])).toEqual([
      ["2026-11-03", "4.000", null],
      ["2026-11-02", "10.500", 3],
    ]);
    expect(w!.lines).toMatchObject([{ qty: "14.500", value: "1239.75" }]);
    expect(w!.value).toBe("1239.75");
    expect(w!.paid).toBe("1000.00");
    expect(w!.difference).toBe("239.75");

    expect([w!.heldPct, w!.held]).toEqual([null, null]); // nothing was agreed to be held back

    // a second rate on the same site: quantities only, never a guessed value
    await contractors.assignContractor(manager, {
      projectId,
      contractorId: contractor.id,
      trade: "محارة",
      basis: "PER_UNIT",
      agreedRate: "40",
    });
    const [after] = (await projectContractors(manager, projectId)).work;
    expect(after!.value).toBeNull();
    expect(after!.lines[0]!.qty).toBe("14.500");

    // no prices for a reader without finance.view
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    await projects.addMember(manager, { projectId, userId: eng.id, role: "SITE_ENGINEER" });
    const seen = await projectContractors(
      { userId: eng.id, role: "SITE_ENGINEER", projectIds: [projectId] },
      projectId,
    );
    expect(seen.work[0]).toMatchObject({ value: null, paid: null, difference: null });
    expect(seen.work[0]!.lines[0]!.value).toBeNull();
  });
});

describe("money held back from a contractor until hand-over", () => {
  it("comes off what is due while he still works here, and is due once every one of his assignments ended", async () => {
    const f = await buildAcceptedVersion(db, manager, { qty: "100" });
    const { projectId } = await projects.createProject(manager, { fromVersionId: f.versionId });
    const line = await db.estimateLine.findFirstOrThrow({ where: { versionId: f.versionId } });
    const contractor = await db.contractor.create({ data: { name: "مقاول محارة", trades: ["محارة"] } });
    const assign = async (retentionPct?: string) =>
      (
        await contractors.assignContractor(manager, {
          projectId,
          contractorId: contractor.id,
          trade: "محارة",
          basis: "PER_UNIT",
          agreedRate: "85.5",
          startedAt: "2026-11-01",
          retentionPct,
        })
      ).assignmentId;
    const first = await assign("10");
    await db.contractorWorkLog.create({
      data: {
        projectId,
        contractorId: contractor.id,
        workDate: new Date("2026-11-02T00:00:00Z"),
        estimateLineId: line.id,
        qtyDone: "14.5",
        createdById: manager.userId,
      },
    });
    await contractors.recordContractorPayment(accountant, {
      projectId,
      contractorId: contractor.id,
      amount: "1000",
      method: "CASH",
      paidAt: "2026-11-05",
    });
    const account = async (ctx = manager) => {
      const all = await projectContractors(ctx, projectId);
      const { value, heldPct, held, paid, difference } = all.work[0]!;
      return { value, heldPct, held, paid, difference, agreed: all.assignments.map((a) => a.retentionPct) };
    };
    // 14.5 × 85.5 = 1239.75; 10 % = 123.975 → 123.98 stays; 1239.75 − 123.98 − 1000
    const held = { value: "1239.75", heldPct: "10", held: "123.98", paid: "1000.00", difference: "115.77" };
    expect(await account()).toEqual({ ...held, agreed: ["10"] });

    // a second agreement at the same rate and percent: the work is not split between the two, so the last one releases it
    const second = await assign("10");
    await contractors.endAssignment(manager, { assignmentId: first, endedAt: "2026-11-20" });
    expect(await account()).toMatchObject(held);
    await contractors.endAssignment(manager, { assignmentId: second, endedAt: "2026-11-25" });
    const released = { value: "1239.75", heldPct: "10", held: "0.00", difference: "239.75" };
    expect(await account()).toMatchObject(released);

    // two percents on one site: which work is held back is not known, so nothing is said to be
    await assign("5");
    expect(await account()).toMatchObject({ value: "1239.75", heldPct: null, held: null, difference: "239.75" });
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    await projects.addMember(manager, { projectId, userId: eng.id, role: "SITE_ENGINEER" });
    const seen = await account({ userId: eng.id, role: "SITE_ENGINEER", projectIds: [projectId] });
    expect(seen).toEqual({
      value: null,
      heldPct: null,
      held: null,
      paid: null,
      difference: null,
      agreed: [null, null, null],
    });
    await expect(assign("101")).rejects.toThrow();
  });
});

describe("contractor payment receipt", () => {
  it("is required for anything but cash and must be a receipt the payer uploaded", async () => {
    const built = await buildProject(db);
    const projectId = built.project.id;
    const contractor = await db.contractor.create({ data: { name: "مقاول كهربا", trades: ["كهربا"] } });
    await contractors.assignContractor(manager, {
      projectId,
      contractorId: contractor.id,
      trade: "كهربا",
      basis: "LUMPSUM",
      agreedTotal: "9000",
    });
    const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: "#fff" } })
      .png()
      .toBuffer();
    const upload = async (ctx: Ctx, kind: "RECEIPT" | "DOCUMENT") =>
      (await uploadFile(ctx, { kind, data: png, mime: "image/png", clientMutationId: randomUUID() })).mediaId;
    const pay = (method: "CASH" | "BANK_TRANSFER" | "CHEQUE" | "INSTAPAY", receiptAssetId?: string) =>
      contractors.recordContractorPayment(accountant, {
        projectId,
        contractorId: contractor.id,
        amount: "100",
        method,
        paidAt: "2026-11-01",
        receiptAssetId,
      });
    for (const m of ["BANK_TRANSFER", "INSTAPAY", "CHEQUE"] as const)
      expect(await code(pay(m))).toBe("CONTRACTOR_RECEIPT_REQUIRED");
    expect(await code(pay("BANK_TRANSFER", "nope"))).toBe("RECEIPT_INVALID");
    expect(await code(pay("BANK_TRANSFER", await upload(owner, "RECEIPT")))).toBe("RECEIPT_INVALID");
    const receipt = await upload(accountant, "RECEIPT");
    const paid = await pay("BANK_TRANSFER", receipt);
    expect(await code(pay("CHEQUE", receipt))).toBe("RECEIPT_INVALID"); // one receipt proves one payment
    expect(await code(pay("CASH"))).toBe("OK");
    const listed = (await projectContractors(manager, projectId)).payments.find((p) => p.id === paid.paymentId);
    expect(listed?.receipt).toEqual({ id: receipt, image: true });
  });
});

describe("change order notices", () => {
  async function setup() {
    const client = await newClient();
    const clientUser = await portalAccount(client.id);
    const projectId = await manualProject(client.id);
    const author: Ctx = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    const { changeOrderId, number } = await co.createChangeOrder(author, { projectId, title: "زيادة" });
    await co.addChangeOrderLine(author, {
      changeOrderId,
      descriptionAr: "نقل مخلفات",
      unitCode: "lumpsum",
      qtyDelta: "1",
      unitPrice: "500",
    });
    const clientCtx: Ctx = { userId: clientUser, role: "CLIENT", clientId: client.id, projectIds: [projectId] };
    return { client, clientUser, clientCtx, projectId, changeOrderId, number, author };
  }
  const notices = (userId: string, changeOrderId: string) =>
    db.notification.findMany({ where: { userId, data: { path: ["changeOrderId"], equals: changeOrderId } } });
  const cards = async (projectId: string) =>
    (
      await db.message.findMany({
        where: { conversation: { projectId, kind: "CLIENT" } },
        select: { card: true },
      })
    ).map((m) => m.card);

  it("sending tells the client and posts the card; the portal decision tells owner and manager", async () => {
    const s = await setup();
    await co.submitChangeOrder(s.author, s.changeOrderId);
    const [n] = await notices(s.clientUser, s.changeOrderId);
    expect(n).toMatchObject({ type: "changeOrder.submitted", url: `/projects/${s.projectId}/change-orders` });
    expect(n!.pushedAt).toBeNull();
    expect(await cards(s.projectId)).toContainEqual({ type: "change_order", code: s.number });

    await co.recordChangeOrderDecision(s.clientCtx, {
      changeOrderId: s.changeOrderId,
      projectId: s.projectId,
      decision: "APPROVED",
    });
    for (const u of [owner.userId, manager.userId, s.author.userId]) {
      const got = await notices(u, s.changeOrderId);
      expect(got.map((x) => x.url)).toEqual([`/projects/${s.projectId}/change-orders/${s.changeOrderId}`]);
    }
  });

  it("a locked client is not notified; the card is still posted", async () => {
    const s = await setup();
    const { invoiceId } = await createManualInvoice(accountant, {
      projectId: s.projectId,
      lines: [{ description: "دفعة", qty: "1", unitPrice: "100" }],
    });
    await issueInvoice(accountant, { invoiceId });
    await db.portalLock.create({
      data: { projectId: s.projectId, invoiceId, lockedById: owner.userId, rule: "MANUAL" },
    });
    await co.submitChangeOrder(s.author, s.changeOrderId);
    expect(await notices(s.clientUser, s.changeOrderId)).toEqual([]);
    expect(await cards(s.projectId)).toContainEqual({ type: "change_order", code: s.number });
  });

  it("a rejection or a withdrawal by somebody else tells the creator once", async () => {
    const s = await setup();
    await co.submitChangeOrder(s.author, s.changeOrderId);
    await co.withdrawChangeOrder(manager, s.changeOrderId);
    expect((await notices(s.author.userId, s.changeOrderId)).map((x) => x.type)).toEqual(["changeOrder.withdrawn"]);
    await co.submitChangeOrder(s.author, s.changeOrderId);
    await co.recordChangeOrderDecision(manager, {
      changeOrderId: s.changeOrderId,
      decision: "REJECTED",
      rejectReason: "غالي",
    });
    expect((await notices(s.author.userId, s.changeOrderId)).map((x) => x.type).sort()).toEqual([
      "changeOrder.decided",
      "changeOrder.withdrawn",
    ]);
    // the person who recorded it is not told about their own action
    expect(await notices(manager.userId, s.changeOrderId)).toEqual([]);
    expect((await notices(owner.userId, s.changeOrderId)).length).toBe(1);
  });
});
