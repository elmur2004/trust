import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import * as fin from "@/modules/finance/payments";
import * as inv from "@/modules/finance/service";
import { hideClientFile, uploadFile, readableMedia } from "@/modules/media/service";
import * as q from "@/modules/quotations/service";
import { buildUser } from "@/test/fixtures/users";
import * as repo from "../repo";
import * as crm from "../service";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return (toProblem(e).body as { code: string }).code;
  }
};
let n = 0;
const phone = () => `0111${String(1_000_000 + ++n).padStart(7, "0")}`;
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC",
  "base64",
);
const at = (days: number) => new Date(Date.now() + days * 86400_000).toISOString();

describe("clients and visits (real Postgres)", () => {
  let owner: Ctx;
  let manager: Ctx;
  let accountant: Ctx;
  let engineer: Ctx;
  let other: Ctx;
  let designer: Ctx;

  const user = async (role: Ctx["role"], name?: string): Promise<Ctx> => ({
    userId: (await buildUser(db, { role, name })).id,
    role,
    projectIds: [],
  });

  beforeAll(async () => {
    owner = await user("OWNER");
    manager = await user("MANAGER");
    accountant = await user("ACCOUNTANT");
    engineer = await user("SITE_ENGINEER", "شيماء");
    other = await user("SITE_ENGINEER");
    designer = await user("DESIGNER");
  });

  const newClient = async (name = "عميل اختبار") =>
    (await crm.createClient(manager, { name, phone: phone(), notes: "ميزانيته محدودة", address: "الشروق" })).clientId;
  const visit = async (clientId: string, o: Partial<Parameters<typeof crm.scheduleVisit>[1]> = {}) =>
    (
      await crm.scheduleVisit(manager, {
        clientId,
        scheduledAt: at(1),
        engineerId: engineer.userId,
        isPaid: false,
        ...o,
      })
    ).visitId;
  const inbox = (userId: string) => db.notification.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
  const events = (clientId: string) => db.clientActivity.findMany({ where: { clientId }, orderBy: { at: "asc" } });

  it("finds Arabic names however the hamza or taa marbuta is typed", async () => {
    const id = await newClient("أحمد فاطمة الإسكندراني");
    for (const term of ["احمد", "أحمد", "فاطمة", "فاطمه", "الاسكندراني"]) {
      const r = await repo.listClients(manager, { q: term, view: "table", page: 1 });
      expect(
        r.rows.map((c) => c.id),
        term,
      ).toContain(id);
    }
  });

  it("a next action can be marked done or cleared, and leaves the overdue list", async () => {
    const id = await newClient();
    await crm.setNextAction(manager, { clientId: id, nextAction: "كلمه", nextActionAt: at(-1) });
    await crm.completeNextAction(manager, { clientId: id });
    expect(await db.client.findUnique({ where: { id } })).toMatchObject({ nextAction: null, nextActionAt: null });
    expect((await events(id)).at(-1)).toMatchObject({ type: "next_action_done", body: "كلمه" });
    expect(await code(crm.completeNextAction(manager, { clientId: id }))).toBe("NO_NEXT_ACTION");
    await crm.setNextAction(manager, { clientId: id, nextAction: "كلمه تاني", nextActionAt: at(1) });
    await crm.setNextAction(manager, { clientId: id, nextAction: null, nextActionAt: null });
    expect((await events(id)).at(-1)!.type).toBe("next_action_cleared");
  });

  it("a client marked lost by mistake while a project runs goes back to execution", async () => {
    const id = await newClient();
    await db.client.update({ where: { id }, data: { stage: "EXECUTION" } });
    await crm.moveStage(manager, { clientId: id, to: "LOST", lostReasonCode: "OTHER", note: "بالغلط" });
    expect(await code(crm.moveStage(manager, { clientId: id, to: "EXECUTION" }))).toBe("STAGE_PROJECT_DRIVEN");
    await db.project.create({
      data: { clientId: id, code: `T-${id}`, name: "مشروع", status: "ACTIVE", radiusM: 100, lat: "30.0", lng: "31.2" },
    });
    expect((await repo.listClients(manager, { view: "table", page: 1, stage: "LOST" })).rows).toContainEqual(
      expect.objectContaining({ id, projectStage: "EXECUTION", lostReason: "بالغلط" }),
    );
    await crm.moveStage(manager, { clientId: id, to: "EXECUTION" });
    expect(await db.client.findUnique({ where: { id } })).toMatchObject({ stage: "EXECUTION", lostReason: null });
  });

  it("the place of a visit is read from a pasted link or coordinates", async () => {
    const id = await newClient();
    const visitId = await visit(id, { place: "https://www.google.com/maps?q=30.0444,31.2357" });
    const read = async () => {
      const v = await db.siteVisit.findUniqueOrThrow({ where: { id: visitId } });
      return v.lat ? `${v.lat.toFixed(4)},${v.lng!.toFixed(4)}` : null;
    };
    expect(await read()).toBe("30.0444,31.2357");
    const edit = (place?: string | null) =>
      crm.scheduleVisit(manager, { id: visitId, clientId: id, scheduledAt: at(1), place, isPaid: false });
    await edit(undefined);
    expect(await read()).toBe("30.0444,31.2357");
    await edit("٣٠٫١ ، ٣١٫٢");
    expect(await read()).toBe("30.1000,31.2000");
    await expect(edit("ورا المسجد")).rejects.toMatchObject({ details: [{ message: "PLACE_UNREADABLE" }] });
    await edit(null);
    expect(await read()).toBeNull();
  });

  it("rescheduling and reassigning is on the timeline and tells the old and the new person; so does cancelling", async () => {
    const e1 = await user("SITE_ENGINEER");
    const e2 = await user("DESIGNER");
    const id = await newClient("أ. سمير");
    const visitId = await visit(id, { engineerId: e1.userId, scheduledAt: "2027-01-06T08:00:00.000Z" });
    const [first] = await inbox(e1.userId);
    expect(first).toMatchObject({ type: "visit.assigned", url: `/clients/${id}?visit=${visitId}` });
    expect(first!.title).toContain("أ. سمير");
    expect(first!.body).toContain("يناير");
    expect(first!.body).toContain("10:00");
    expect(first!.body).toContain("الشروق");
    expect(first!.body).not.toContain("2027-01-06T");

    const edit = (engineerId: string, scheduledAt: string) =>
      crm.scheduleVisit(manager, { id: visitId, clientId: id, engineerId, scheduledAt, isPaid: false });
    await edit(e1.userId, "2027-01-06T08:00:00.000Z"); // nothing changed: nobody is bothered
    expect(await inbox(e1.userId)).toHaveLength(1);
    await edit(e1.userId, "2027-01-07T08:00:00.000Z");
    expect((await inbox(e1.userId)).at(-1)!.type).toBe("visit.changed");
    await edit(e2.userId, "2027-01-07T08:00:00.000Z");
    expect((await inbox(e1.userId)).at(-1)!.type).toBe("visit.unassigned");
    expect((await inbox(e2.userId)).at(-1)!.type).toBe("visit.assigned");
    expect((await events(id)).filter((a) => a.type === "visit_changed")).toHaveLength(2);
    await crm.cancelVisit(manager, { visitId, reason: "العميل اعتذر" });
    expect((await inbox(e2.userId)).at(-1)!.type).toBe("visit.cancelled");
  });

  it("the assigned engineer sees only name, phone, address, place and the visit's notes, and marks it done once", async () => {
    const id = await newClient("م. هدى");
    const visitId = await visit(id, { notes: "الدور التالت", scheduledAt: at(-2) });
    await visit(id, { engineerId: designer.userId });

    const mine = await repo.myVisits(engineer);
    const v = mine.find((x) => x.id === visitId)!;
    expect(v).toMatchObject({ clientName: "م. هدى", address: "الشروق", notes: "الدور التالت", status: "SCHEDULED" });
    expect(JSON.stringify(mine)).not.toContain("ميزانيته");
    expect(mine.every((x) => !("clientId" in x))).toBe(true);
    expect((await repo.myVisits(other)).map((x) => x.id)).not.toContain(visitId);
    expect((await repo.myVisits(designer)).map((x) => x.id)).not.toContain(visitId);
    expect(await code(repo.myVisits(accountant))).toBe("FORBIDDEN");

    const done = { visitId, outcome: "شقة 120 متر", clientMutationId: crypto.randomUUID() };
    expect(await code(crm.completeVisit(other, done))).toBe("FORBIDDEN");
    expect(await code(crm.completeVisit(other, { ...done, visitId: "nope" }))).toBe("FORBIDDEN");
    expect(await crm.completeVisit(engineer, done)).toMatchObject({ replay: false });
    expect(await crm.completeVisit(engineer, done)).toMatchObject({ replay: true });
    expect(await code(crm.completeVisit(engineer, { ...done, outcome: "كلام تاني" }))).toBe("VISIT_CLOSED");
    expect((await events(id)).filter((a) => a.type === "visit_done")).toHaveLength(1);
    expect(await code(crm.cancelVisit(engineer, { visitId, reason: "x" }))).toBe("FORBIDDEN");
  });

  it("visit photos show on the visit; the engineer and the office can read them, another engineer cannot", async () => {
    const id = await newClient();
    const visitId = await visit(id);
    const up = await uploadFile(engineer, { data: png, mime: "image/png", kind: "PHOTO", siteVisitId: visitId });
    const profile = (await repo.getClientProfile(manager, id))!;
    expect(profile.visits[0]!.photos).toEqual([up.mediaId]);
    expect((await repo.myVisits(engineer)).find((x) => x.id === visitId)!.photos).toEqual([up.mediaId]);
    expect(await code(readableMedia(manager, up.mediaId))).toBe("OK");
    expect(await code(readableMedia(other, up.mediaId))).toBe("FORBIDDEN");
  });

  it("the client's files are listed with who added them, for those who may view the client", async () => {
    const id = await newClient();
    const up = await uploadFile(manager, {
      data: Buffer.from("%PDF-1.4\n%%EOF"),
      mime: "application/pdf",
      fileName: "مخطط الشقة.pdf",
      kind: "DOCUMENT",
      clientId: id,
    });
    const files = (await repo.getClientProfile(accountant, id))!.files;
    expect(files).toEqual([expect.objectContaining({ id: up.mediaId, name: "مخطط الشقة.pdf", image: false })]);
    expect(files[0]!.byName).toBeTruthy();
    expect(await code(uploadFile(accountant, { data: png, mime: "image/png", kind: "PHOTO", clientId: id }))).toBe(
      "FORBIDDEN",
    );
  });

  it("an image keeps its name, and a file added by mistake leaves the card without being deleted", async () => {
    const id = await newClient();
    const up = await uploadFile(manager, {
      data: png,
      mime: "image/png",
      kind: "DOCUMENT",
      clientId: id,
      fileName: "صورة البطاقة.png",
    });
    expect((await repo.getClientProfile(manager, id))!.files.map((f) => f.name)).toEqual(["صورة البطاقة.webp"]);
    expect(await code(hideClientFile(accountant, up.mediaId))).toBe("FORBIDDEN");
    expect(await code(hideClientFile(manager, "no-such-file"))).toBe("NOT_FOUND");
    expect(await hideClientFile(manager, up.mediaId)).toEqual({ clientId: id });
    await hideClientFile(manager, up.mediaId); // a second press changes nothing
    expect((await repo.getClientProfile(manager, id))!.files).toEqual([]);
    const kept = await db.mediaAsset.findUniqueOrThrow({ where: { id: up.mediaId } });
    expect(kept).toMatchObject({ visibility: "HIDDEN", clientId: id });
    expect(await db.auditLog.count({ where: { action: "client.file.hide", entityId: id } })).toBe(1);
    // a payment receipt belongs to its payment: it can't be taken away here
    const receipt = await uploadFile(accountant, { data: png, mime: "image/png", kind: "RECEIPT", clientId: id });
    expect(await code(hideClientFile(manager, receipt.mediaId))).toBe("NOT_FOUND");
  });

  it("the overdue list keeps every open past visit, the week list follows the chosen week and person", async () => {
    const e = await user("SITE_ENGINEER");
    const id = await newClient();
    const old = await visit(id, { engineerId: e.userId, scheduledAt: at(-40) });
    const next = await visit(id, { engineerId: e.userId, scheduledAt: "2027-03-10T09:00:00.000Z" });
    const r = await repo.visitsWeek(manager, { week: "2027-03-10", engineerId: e.userId });
    expect(r.start).toBe("2027-03-06"); // Saturday
    expect(r.visits.map((v) => v.id)).toEqual([next]);
    expect(r.overdue.map((v) => v.id)).toEqual([old]);
    const jump = await repo.visitsWeek(manager, { visitId: next });
    expect(jump.start).toBe("2027-03-06");
  });

  it("invoices and payments are written on the timeline, and the profile says preparation is paid", async () => {
    const id = await newClient();
    const prep = await q.saveService(owner, {
      code: "ESTIMATE_PREP",
      nameAr: "عمل مقايسة",
      basis: "FIXED",
      defaultPrice: "1500",
      isFree: false,
      sortOrder: 1,
    });
    const quo = await q.createQuotation(manager, { clientId: id, serviceIds: [prep.id] });
    await q.sendQuotation(manager, quo.quotationId);
    const { invoiceId } = await q.recordQuotationDecision(manager, {
      quotationId: quo.quotationId,
      decision: "ACCEPTED",
    });
    await inv.issueInvoice(accountant, { invoiceId: invoiceId! });
    expect((await repo.getClientProfile(manager, id))!.prepPaid).toBe(false);
    const pay = await fin.recordPayment(accountant, {
      clientId: id,
      amount: "1500.00",
      method: "CASH",
      receivedAt: new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }),
      clientMutationId: crypto.randomUUID(),
    });
    const profile = (await repo.getClientProfile(manager, id))!;
    expect(profile.prepPaid).toBe(true);
    expect(profile.totals).toEqual({ invoiced: "1500.00", paid: "1500.00", open: "0.00" });
    await fin.voidPayment(accountant, { paymentId: pay.paymentId, reason: "اتسجلت بالغلط" });
    const rows = await events(id);
    const of = (t: string) => rows.find((a) => a.type === t);
    expect(of("invoice_issued")!.data).toMatchObject({ invoiceId });
    expect(of("payment")!.data).toMatchObject({ amount: "1500.00" });
    expect(of("payment_void")).toMatchObject({ body: "اتسجلت بالغلط", data: { amount: "1500.00" } });
  });
});
