import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { todayCairo } from "@/lib/time";
import { getClientProfile } from "@/modules/crm/repo";
import * as crm from "@/modules/crm/service";
import { recordPayment } from "@/modules/finance/payments";
import { issueInvoice } from "@/modules/finance/service";
import { quotationPdfKey } from "@/pdf/keys";
import { DocumentPdf } from "@/pdf/templates/document";
import { estimatePrepStatus } from "@/modules/estimates/prep";
import { buildUser } from "@/test/fixtures/users";
import { buildQuotationPdfData } from "../pdf-data";
import { getQuotation, listQuotations } from "../repo";
import { listFilter } from "../schema";
import * as q from "../service";

const problem = async (p: Promise<unknown>) => {
  try {
    await p;
    return 200;
  } catch (e) {
    return toProblem(e).status;
  }
};
let n = 0;
const phone = () => `0111${String(2_000_000 + ++n).padStart(7, "0")}`;

describe("quotations (real Postgres)", () => {
  let manager: Ctx;
  let accountant: Ctx;
  let engineer: Ctx;
  let prep: string;
  let design: string;
  let visit: string;

  beforeAll(async () => {
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    accountant = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    engineer = { userId: (await buildUser(db, { role: "SITE_ENGINEER" })).id, role: "SITE_ENGINEER", projectIds: [] };
    const service = async (
      code: "SITE_VISIT" | "ESTIMATE_PREP" | "DESIGN_3D",
      nameAr: string,
      basis: "FIXED" | "PER_M2" | "PER_VISIT",
      defaultPrice: string,
    ) => (await q.saveService(manager, { code, nameAr, basis, defaultPrice, isFree: false, sortOrder: 0 })).id;
    visit = await service("SITE_VISIT", "زيارة موقع", "PER_VISIT", "500");
    prep = await service("ESTIMATE_PREP", "عمل مقايسة", "FIXED", "1500");
    design = await service("DESIGN_3D", "تصميم 3D", "PER_M2", "250");
  });

  const newClient = async (name = "عميل اختبار") =>
    (await crm.createClient(manager, { name, phone: phone(), source: "facebook" })).clientId;
  const draft = async (clientId: string, serviceIds = [prep]) =>
    (await q.createQuotation(manager, { clientId, serviceIds })).quotationId;
  const sent = async (clientId: string) => {
    const id = await draft(clientId);
    await q.sendQuotation(manager, id);
    return id;
  };
  const row = (id: string) => db.quotation.findUniqueOrThrow({ where: { id } });
  const list = async (filter: Record<string, string>) => (await listQuotations(manager, listFilter.parse(filter))).rows;
  const ids = async (filter: Record<string, string>) => (await list(filter)).map((r) => r.id);
  const pay = (clientId: string, amount: string) =>
    recordPayment(accountant, {
      clientId,
      amount,
      method: "CASH",
      receivedAt: todayCairo(),
      clientMutationId: randomUUID(),
    });

  it("send → new version → accept → invoice → part paid → paid, shown and filtered everywhere", async () => {
    const clientId = await newClient();
    const first = await sent(clientId);

    // the new version remembers its original, so it replaces it however it is opened and sent later
    const v2 = await q.duplicateQuotation(manager, first);
    expect((await row(v2.quotationId)).versionOfId).toBe(first);
    // pressing again opens the same draft instead of making a second one
    expect((await q.duplicateQuotation(manager, first)).quotationId).toBe(v2.quotationId);
    expect((await getQuotation(manager, v2.quotationId))!.versionOf).toMatchObject({ id: first, status: "SENT" });
    await q.addQuotationLine(manager, { quotationId: v2.quotationId, serviceId: design, qty: "10" });
    await q.sendQuotation(manager, v2.quotationId);
    expect(await row(first)).toMatchObject({ status: "REJECTED", replacedById: v2.quotationId });
    expect(await problem(q.recordQuotationDecision(manager, { quotationId: first, decision: "ACCEPTED" }))).toBe(409);

    const { invoiceId } = await q.recordQuotationDecision(manager, {
      quotationId: v2.quotationId,
      decision: "ACCEPTED",
    });
    await issueInvoice(accountant, { invoiceId: invoiceId! });
    const state = async () => (await getQuotation(manager, v2.quotationId))!.displayStatus;
    expect(await state()).toBe("INVOICED");
    expect(await ids({ clientId, status: "INVOICED" })).toEqual([v2.quotationId]);

    await pay(clientId, "1000");
    expect(await state()).toBe("PARTIAL");
    expect(await ids({ clientId, status: "PARTIAL" })).toEqual([v2.quotationId]);
    expect(await ids({ clientId, status: "INVOICED" })).toEqual([]);
    expect(await ids({ clientId, status: "PAID" })).toEqual([]);

    await pay(clientId, "3000");
    expect(await state()).toBe("PAID");
    expect((await row(v2.quotationId)).status).toBe("INVOICED"); // derived, never stored
    expect((await list({ clientId, status: "PAID" }))[0]).toMatchObject({
      status: "PAID",
      invoice: { id: invoiceId },
    });
    const profile = (await getClientProfile(manager, clientId))!;
    expect(profile.quotations.find((x) => x.id === v2.quotationId)!.status).toBe("PAID");
    expect((await buildQuotationPdfData(db, v2.quotationId)).status?.label).toBe("مدفوع");
  });

  it("a preparation quotation may be for nothing: accepted, it has no invoice and counts as paid", async () => {
    const clientId = await newClient();
    const id = await draft(clientId);
    const [line] = (await getQuotation(manager, id))!.lines;
    await q.updateQuotationLine(manager, { lineId: line!.id, unitPrice: "0" });
    await q.sendQuotation(manager, id);
    expect((await estimatePrepStatus(manager, clientId)).state).toBe("UNPAID"); // the client hasn't said yes yet
    const r = await q.recordQuotationDecision(manager, { quotationId: id, decision: "ACCEPTED" });
    expect(r.invoiceId ?? null).toBeNull();
    expect(await db.invoice.count({ where: { quotationId: id } })).toBe(0);
    expect(await estimatePrepStatus(manager, clientId)).toMatchObject({ state: "PAID", warn: false, blocked: false });
  });

  it("a draft whose original was decided meanwhile says so and is sent on its own", async () => {
    const clientId = await newClient();
    const accepted = await sent(clientId);
    const v = await q.duplicateQuotation(manager, accepted);
    await q.recordQuotationDecision(manager, { quotationId: accepted, decision: "ACCEPTED" });
    expect((await getQuotation(manager, v.quotationId))!.versionOf).toMatchObject({ status: "ACCEPTED" });
    const r = await q.sendQuotation(manager, v.quotationId);
    expect(r).toMatchObject({ status: "SENT", replaced: false });
    expect(await row(accepted)).toMatchObject({ status: "ACCEPTED", replacedById: null });

    // replaced by another version meanwhile
    const original = await sent(clientId);
    const a = await q.duplicateQuotation(manager, original);
    const other = await draft(clientId);
    await db.quotation.update({ where: { id: other }, data: { versionOfId: original } });
    await q.sendQuotation(manager, other);
    const dto = (await getQuotation(manager, a.quotationId))!;
    expect(dto.versionOf).toMatchObject({ status: "REJECTED", replacedBy: { id: other } });
    expect((await q.sendQuotation(manager, a.quotationId)).replaced).toBe(false);
    expect((await row(original)).replacedById).toBe(other);
  });

  it("only a SENT quotation becomes an original; a copy of another one is a plain quotation", async () => {
    const clientId = await newClient();
    const id = await sent(clientId);
    await q.recordQuotationDecision(manager, { quotationId: id, decision: "REJECTED", reason: "غالي عليه" });
    const copy = await q.duplicateQuotation(manager, id);
    expect((await row(copy.quotationId)).versionOfId).toBeNull();
    expect(copy.replaces).toBeNull();
  });

  it("discarding a draft keeps its number, hides it from the list and frees its visit", async () => {
    const clientId = await newClient();
    const { visitId } = await crm.scheduleVisit(manager, {
      clientId,
      scheduledAt: new Date().toISOString(),
      isPaid: true,
    });
    const made = await q.createQuotation(manager, { clientId, fromVisitId: visitId, serviceIds: [] });
    const id = made.quotationId;
    expect(await problem(q.discardQuotation(engineer, id))).toBe(403);
    await q.discardQuotation(manager, id);

    expect(await row(id)).toMatchObject({ status: "CANCELLED", number: made.number });
    expect((await db.siteVisit.findUniqueOrThrow({ where: { id: visitId } })).quotationId).toBeNull();
    expect(await ids({ clientId })).toEqual([]);
    expect(await ids({ clientId, status: "CANCELLED" })).toEqual([id]);
    expect(await problem(q.sendQuotation(manager, id))).toBe(423);
    expect(await problem(q.addQuotationLine(manager, { quotationId: id, serviceId: visit, qty: "1" }))).toBe(423);
    expect(await problem(q.recordQuotationDecision(manager, { quotationId: id, decision: "ACCEPTED" }))).toBe(409);
    expect(await problem(q.discardQuotation(manager, id))).toBe(423);
    expect((await buildQuotationPdfData(db, id)).status?.label).toBe("ملغي");
    expect(await db.auditLog.count({ where: { action: "quotation.discard", entityId: id } })).toBe(1);
    // the visit can get a quotation again
    await q.createQuotation(manager, { clientId, fromVisitId: visitId, serviceIds: [] });

    const sentOne = await sent(clientId);
    expect(await problem(q.discardQuotation(manager, sentOne))).toBe(423);
  });

  it("the new version of a visit's quotation takes over the visit", async () => {
    const clientId = await newClient();
    const { visitId } = await crm.scheduleVisit(manager, {
      clientId,
      scheduledAt: new Date().toISOString(),
      isPaid: true,
    });
    const first = (await q.createQuotation(manager, { clientId, fromVisitId: visitId, serviceIds: [] })).quotationId;
    await q.sendQuotation(manager, first);
    const v = await q.duplicateQuotation(manager, first);
    await q.sendQuotation(manager, v.quotationId);
    expect((await db.siteVisit.findUniqueOrThrow({ where: { id: visitId } })).quotationId).toBe(v.quotationId);
  });

  it("search finds the client by any Arabic spelling, and the number with Arabic digits", async () => {
    const clientId = await newClient("أحمد فاطمة");
    const id = await draft(clientId);
    for (const term of ["احمد", "أحمد", "فاطمه", "احمد فاطمة"]) expect(await ids({ q: term })).toContain(id);
    const number = (await row(id)).number;
    const tail = number.slice(-4).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]!);
    expect(await ids({ q: tail })).toContain(id);
    expect(await ids({ q: "مفيش حد كده" })).toEqual([]);
  });

  it("the unit of each service and the status print on the PDF; a status change is a new file", async () => {
    const clientId = await newClient();
    const id = await draft(clientId, [prep, design, visit]);
    const data = await buildQuotationPdfData(db, id);
    expect(data.lines.map((l) => l.unit)).toEqual(["ثابت", "م²", "زيارة"]);
    expect(data.status?.label).toBe("مسودة");
    const html = renderToStaticMarkup(createElement(DocumentPdf, { d: data }));
    for (const text of ["م²", "زيارة", "ثابت", "مسودة"]) expect(html).toContain(text);
    await q.sendQuotation(manager, id);
    const before = await quotationPdfKey(db, id);
    await q.recordQuotationDecision(manager, { quotationId: id, decision: "REJECTED", reason: "غالي عليه" });
    expect(await quotationPdfKey(db, id)).not.toBe(before);
    expect((await buildQuotationPdfData(db, id)).status?.label).toBe("مرفوض");
  });
});
