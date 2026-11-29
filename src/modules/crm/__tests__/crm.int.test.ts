import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { decide } from "@/modules/approvals/service";
import * as est from "@/modules/estimates/service";
import * as fin from "@/modules/finance/service";
import * as q from "@/modules/quotations/service";
import { buildBrickCatalog } from "@/test/fixtures/catalog";
import { buildUser } from "@/test/fixtures/users";
import { pipelineStats } from "../repo";
import * as crm from "../service";

const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return 200;
  } catch (e) {
    return toProblem(e).status;
  }
};
let n = 0;
const phone = () => `0100${String(1_000_000 + ++n).padStart(7, "0")}`;

describe("CRM, quotations and invoices (real Postgres)", () => {
  let manager: Ctx;
  let accountant: Ctx;
  let engineer: Ctx;
  let cat: Awaited<ReturnType<typeof buildBrickCatalog>>;
  let visitService: string;
  let prepService: string;

  beforeAll(async () => {
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    accountant = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    engineer = { userId: (await buildUser(db, { role: "SITE_ENGINEER" })).id, role: "SITE_ENGINEER", projectIds: [] };
    cat = await buildBrickCatalog(db);
    visitService = (
      await q.saveService(manager, {
        code: "SITE_VISIT",
        nameAr: "زيارة موقع",
        basis: "PER_VISIT",
        defaultPrice: "500",
        isFree: false,
        sortOrder: 0,
      })
    ).id;
    prepService = (
      await q.saveService(manager, {
        code: "ESTIMATE_PREP",
        nameAr: "عمل مقايسة",
        basis: "FIXED",
        defaultPrice: "1500",
        isFree: false,
        sortOrder: 1,
      })
    ).id;
  });

  const newClient = (name = "عميل اختبار") => crm.createClient(manager, { name, phone: phone(), source: "facebook" });
  const stageOf = async (id: string) => (await db.client.findUniqueOrThrow({ where: { id } })).stage;

  it("creates a numbered lead with a stage-history row and warns on a duplicate phone", async () => {
    const p = phone();
    const a = await crm.createClient(manager, { name: "أحمد", phone: p });
    expect(a.code).toMatch(/^CL-\d{4}-\d{4}$/);
    expect(await stageOf(a.clientId)).toBe("LEAD");
    expect(await db.clientStageChange.count({ where: { clientId: a.clientId, toStage: "LEAD" } })).toBe(1);
    const b = await crm.createClient(manager, { name: "أحمد تاني", phone: p });
    expect(b.duplicatePhoneOf?.id).toBe(a.clientId);
  });

  it("events move the client forward: visit → quotation → estimate sent → accepted; never backwards", async () => {
    const c = await newClient();
    const { visitId } = await crm.scheduleVisit(manager, {
      clientId: c.clientId,
      scheduledAt: new Date().toISOString(),
      engineerId: engineer.userId,
      isPaid: true,
    });
    expect(await stageOf(c.clientId)).toBe("VISIT");
    expect(await db.notification.count({ where: { userId: engineer.userId, type: "visit.assigned" } })).toBeGreaterThan(
      0,
    );
    await crm.completeVisit(manager, { visitId, outcome: "الشقة محتاجة تشطيب كامل" });

    const quo = await q.createQuotation(manager, {
      clientId: c.clientId,
      fromVisitId: visitId,
      serviceIds: [prepService],
    });
    const draft = await db.quotation.findUniqueOrThrow({ where: { id: quo.quotationId }, include: { lines: true } });
    expect(draft.lines).toHaveLength(2); // paid visit line + estimate preparation
    expect(draft.total.toFixed(2)).toBe("2000.00");
    await q.sendQuotation(manager, quo.quotationId);
    expect(await stageOf(c.clientId)).toBe("QUOTATION");

    const e = await est.createEstimate(manager, {
      from: { kind: "blank" },
      title: "شقة",
      clientId: c.clientId,
      regionId: cat.region.id,
    });
    const { sectionId } = await est.addSection(manager, { versionId: e.versionId, titleAr: "مباني" });
    await est.addLine(manager, {
      versionId: e.versionId,
      sectionId,
      catalogItemId: cat.item.id,
      qty: "10",
      clientSuppliedMaterials: false,
    });
    await est.submitForReview(manager, e.versionId);
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: e.versionId, status: "PENDING" } });
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
    await est.sendVersion(manager, e.versionId);
    expect(await stageOf(c.clientId)).toBe("ESTIMATE");
    // a later visit never moves the client back
    await crm.scheduleVisit(manager, { clientId: c.clientId, scheduledAt: new Date().toISOString(), isPaid: false });
    expect(await stageOf(c.clientId)).toBe("ESTIMATE");
    await est.recordClientDecision(manager, { versionId: e.versionId, decision: "ACCEPTED" });
    expect(await stageOf(c.clientId)).toBe("CONTRACT");
    const history = await db.clientStageChange.findMany({ where: { clientId: c.clientId }, orderBy: { at: "asc" } });
    expect(history.map((h) => h.toStage)).toEqual(["LEAD", "VISIT", "QUOTATION", "ESTIMATE", "CONTRACT"]);
  });

  it("manual moves: LOST needs a reason, project stages refused, LOST is sticky for events, stale drag 409", async () => {
    const c = await newClient();
    expect(await status(crm.moveStage(manager, { clientId: c.clientId, to: "LOST" }))).toBe(422);
    expect(await status(crm.moveStage(manager, { clientId: c.clientId, to: "EXECUTION" }))).toBe(409);
    await crm.moveStage(manager, { clientId: c.clientId, to: "LOST", lostReasonCode: "PRICE", note: "السعر عالي" });
    await crm.scheduleVisit(manager, { clientId: c.clientId, scheduledAt: new Date().toISOString(), isPaid: false });
    expect(await stageOf(c.clientId)).toBe("LOST");
    expect(await db.clientActivity.count({ where: { clientId: c.clientId, type: "event_on_lost" } })).toBe(1);
    expect(
      await status(
        crm.moveStage(manager, { clientId: c.clientId, to: "VISIT", expectedUpdatedAt: "2000-01-01T00:00:00.000Z" }),
      ),
    ).toBe(409);
    await crm.moveStage(manager, { clientId: c.clientId, to: "VISIT", note: "رجع تاني" });
    expect((await db.client.findUniqueOrThrow({ where: { id: c.clientId } })).lostReasonCode).toBeNull();
  });

  it("a sent quotation is frozen; acceptance creates a DRAFT invoice; the accountant issues it (manager 403)", async () => {
    const c = await newClient();
    const quo = await q.createQuotation(manager, { clientId: c.clientId, serviceIds: [prepService, visitService] });
    const rev = (await db.quotation.findUniqueOrThrow({ where: { id: quo.quotationId } })).editRevision;
    expect(
      await status(
        q.updateQuotationHeader(manager, { quotationId: quo.quotationId, expectedRevision: rev, discount: "100" }),
      ),
    ).toBe(422);
    await q.updateQuotationHeader(manager, {
      quotationId: quo.quotationId,
      expectedRevision: rev,
      discount: "200",
      discountReason: "عميل قديم",
    });
    await q.sendQuotation(manager, quo.quotationId);
    const line = await db.quotationLine.findFirstOrThrow({ where: { quotationId: quo.quotationId } });
    expect(await status(db.quotationLine.update({ where: { id: line.id }, data: { qty: "2" } }))).toBe(423);
    expect(await status(db.quotation.update({ where: { id: quo.quotationId }, data: { terms: "x" } }))).toBe(423);
    expect(
      await status(q.addQuotationLine(manager, { quotationId: quo.quotationId, serviceId: prepService, qty: "1" })),
    ).toBe(423);

    const r = await q.recordQuotationDecision(manager, { quotationId: quo.quotationId, decision: "ACCEPTED" });
    const inv = await db.invoice.findUniqueOrThrow({ where: { id: r.invoiceId! }, include: { lines: true } });
    expect(inv.status).toBe("DRAFT");
    expect(inv.total.toFixed(2)).toBe("1800.00");
    expect(inv.discount.toFixed(2)).toBe("200.00");
    expect(inv.lines).toHaveLength(2);
    expect(await status(fin.issueInvoice(manager, { invoiceId: inv.id }))).toBe(403);
    const issued = await fin.issueInvoice(accountant, { invoiceId: inv.id });
    expect(issued.number).toMatch(/^INV-\d{4}-\d{4}$/);
    expect((await db.quotation.findUniqueOrThrow({ where: { id: quo.quotationId } })).status).toBe("INVOICED");
    const after = await db.invoice.findUniqueOrThrow({ where: { id: inv.id } });
    expect(after.billToNameSnapshot).toBe("عميل اختبار");
    expect(await status(db.invoice.update({ where: { id: inv.id }, data: { total: "1" } }))).toBe(423);
  });

  it("a duplicate replaces the sent quotation when it is sent", async () => {
    const c = await newClient();
    const a = await q.createQuotation(manager, { clientId: c.clientId, serviceIds: [prepService] });
    const rev = (await db.quotation.findUniqueOrThrow({ where: { id: a.quotationId } })).editRevision;
    await q.updateQuotationHeader(manager, {
      quotationId: a.quotationId,
      expectedRevision: rev,
      discount: "100",
      discountReason: "خصم",
    });
    await q.sendQuotation(manager, a.quotationId);
    const b = await q.duplicateQuotation(manager, a.quotationId);
    expect((await db.quotation.findUniqueOrThrow({ where: { id: b.quotationId } })).discount.toFixed(2)).toBe("100.00");
    expect(b.replaces).toBe(a.quotationId);
    await q.sendQuotation(manager, b.quotationId, { replacesId: a.quotationId });
    const old = await db.quotation.findUniqueOrThrow({ where: { id: a.quotationId } });
    expect(old.status).toBe("REJECTED");
    expect(old.replacedById).toBe(b.quotationId);
  });

  it("quotation numbers are gapless under parallel creates", async () => {
    const c = await newClient();
    const made = await Promise.all(
      Array.from({ length: 6 }, () => q.createQuotation(manager, { clientId: c.clientId, serviceIds: [] })),
    );
    const nums = made.map((m) => Number(m.number.slice(-4))).sort((x, y) => x - y);
    for (let i = 1; i < nums.length; i++) expect(nums[i]! - nums[i - 1]!).toBe(1);
  });

  it("expiry closes SENT quotations past their validity", async () => {
    const c = await newClient();
    const a = await q.createQuotation(manager, { clientId: c.clientId, serviceIds: [prepService] });
    await q.sendQuotation(manager, a.quotationId);
    const r = await q.expireSentQuotations("2999-01-01");
    expect(r.expired).toBeGreaterThan(0);
    expect((await db.quotation.findUniqueOrThrow({ where: { id: a.quotationId } })).status).toBe("EXPIRED");
  });

  it("pipeline stats count stage entries per Cairo month and conversion", async () => {
    const s = await pipelineStats(manager, { months: 2 });
    const m = s.months.at(-1)!;
    expect(m.entered.LEAD).toBeGreaterThanOrEqual(5);
    expect(m.entered.VISIT).toBeGreaterThanOrEqual(1);
    expect(m.conversion.LEAD).not.toBeNull();
    expect(s.current.CONTRACT).toBeGreaterThanOrEqual(1);
  });

  it("a visit engineer must be office/field staff; a paid visit gets one quotation even with parallel clicks", async () => {
    const c = await newClient();
    const portalUser = await buildUser(db, { role: "CLIENT" });
    expect(
      await status(
        crm.scheduleVisit(manager, {
          clientId: c.clientId,
          scheduledAt: new Date().toISOString(),
          engineerId: portalUser.id,
          isPaid: false,
        }),
      ),
    ).toBe(422);
    expect(await db.notification.count({ where: { userId: portalUser.id } })).toBe(0);
    const { visitId } = await crm.scheduleVisit(manager, {
      clientId: c.clientId,
      scheduledAt: new Date().toISOString(),
      isPaid: true,
    });
    const r = await Promise.allSettled([
      q.createQuotation(manager, { clientId: c.clientId, fromVisitId: visitId, serviceIds: [] }),
      q.createQuotation(manager, { clientId: c.clientId, fromVisitId: visitId, serviceIds: [] }),
    ]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });

  it("authz: accountant cannot create clients or move stages; engineer cannot read clients or quotations", async () => {
    expect(await status(crm.createClient(accountant, { name: "x", phone: phone() }))).toBe(403);
    const c = await newClient();
    expect(await status(crm.moveStage(accountant, { clientId: c.clientId, to: "VISIT" }))).toBe(403);
    expect(await status(q.createQuotation(engineer, { clientId: c.clientId, serviceIds: [] }))).toBe(403);
    expect(await status(pipelineStats(engineer, { months: 1 }))).toBe(403);
  });
});
