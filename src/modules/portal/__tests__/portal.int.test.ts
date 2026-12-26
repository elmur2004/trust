/** The client portal (docs/modules/09 "Client portal", "Portal lock"): home, documents, invoices, PDFs, the lock. */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { addDays, asDbDate, todayCairo } from "@/lib/time";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { expectPortalSafe } from "@/test/portal-safety";
import { GET as pdfGet, HEAD as pdfHead } from "@/app/api/pdf/[kind]/[id]/route";
import { lockPortal } from "@/modules/finance/lock";
import { recordPayment } from "@/modules/finance/payments";
import { issueInvoice } from "@/modules/finance/service";
import {
  portalClientLock,
  portalDocuments,
  portalEstimate,
  portalHome,
  portalInvoices,
  portalLockState,
} from "../repo";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("@/lib/auth/session", () => ({ requireCtx: async () => who.ctx }));
vi.mock("@/lib/jobs/enqueue", () => ({ enqueue: async () => null }));

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return 200;
  } catch (e) {
    return toProblem(e).status;
  }
};

const today = todayCairo();
let seq = 0;

async function portalClient(projects = 1) {
  const user = await buildUser(db, { role: "CLIENT" });
  const made = [];
  let clientId: string;
  if (projects === 0) {
    clientId = (
      await db.client.create({
        data: { code: `CL-P-${randomUUID().slice(0, 6)}`, name: "عميل بلا مشروع", phone: "010" },
      })
    ).id;
  } else {
    const first = await buildProject(db, { members: [{ userId: user.id, role: "CLIENT" }] });
    clientId = first.client.id;
    made.push(first.project.id);
    for (let k = 1; k < projects; k++) {
      const p = await db.project.create({
        data: {
          code: `PRJ-P-${randomUUID().slice(0, 6)}`,
          name: "موقع تاني",
          clientId,
          lat: "30.1",
          lng: "31.6",
          status: "ACTIVE",
        },
      });
      await db.projectMember.create({ data: { projectId: p.id, userId: user.id, role: "CLIENT" } });
      made.push(p.id);
    }
  }
  await db.client.update({ where: { id: clientId }, data: { portalUserId: user.id } });
  const ctx: Ctx = { userId: user.id, role: "CLIENT", clientId, projectIds: made };
  return { ctx, clientId, projectId: made[0]!, projects: made };
}

/** A version with two sections (محارة then دهانات), one line each. */
async function estimate(clientId: string, status: "DRAFT" | "SENT" | "ACCEPTED", title = "تشطيب") {
  seq += 1;
  const region = await db.region.create({ data: { nameAr: `منطقة ${randomUUID().slice(0, 6)}` } });
  const e = await db.estimate.create({
    data: { number: `EST-P-${seq}-${randomUUID().slice(0, 4)}`, title, clientId },
  });
  const v = await db.estimateVersion.create({
    data: {
      estimateId: e.id,
      versionNo: 1,
      regionId: region.id,
      supervisionPct: "0",
      priceListAsOf: new Date(),
      directCost: "90000.00",
      subtotalMaterials: "90000.00",
      grandTotal: "90000.00",
      discountReason: "عميل قديم",
    },
  });
  const lines: string[] = [];
  for (const [i, name] of ["محارة", "دهانات"].entries()) {
    const section = await db.estimateSection.create({
      data: { versionId: v.id, titleAr: name, sortOrder: i, subtotal: "45000.00" },
    });
    const line = await db.estimateLine.create({
      data: {
        versionId: v.id,
        sectionId: section.id,
        descriptionSnapshotAr: `بند ${name}`,
        unitSnapshot: "m2",
        qty: "100",
        computedUnitPrice: "450",
        materialUnitCostSnapshot: "450",
        lineTotal: "45000.00",
        sortOrder: i,
      },
    });
    lines.push(line.id);
  }
  if (status !== "DRAFT") {
    await db.$transaction([
      db.$executeRaw`ALTER TABLE "EstimateVersion" DISABLE TRIGGER USER`,
      db.estimateVersion.update({
        where: { id: v.id },
        data: {
          status,
          sentAt: new Date(),
          contentHash: "h".repeat(32),
          titleSnapshot: title,
          ...(status === "ACCEPTED"
            ? { acceptedAt: new Date(), acceptedById: "staff", decisionChannel: "STAFF_RECORDED", decidedById: "staff" }
            : {}),
        },
      }),
      db.$executeRaw`ALTER TABLE "EstimateVersion" ENABLE TRIGGER USER`,
    ]);
  }
  return { estimateId: e.id, versionId: v.id, lines };
}

async function quotation(
  clientId: string,
  status: "DRAFT" | "SENT" | "ACCEPTED" | "REJECTED" | "CANCELLED",
  replacedById: string | null = null,
) {
  const q = await db.quotation.create({
    data: {
      number: `QUO-P-${randomUUID().slice(0, 8)}`,
      clientId,
      subtotal: "1500",
      total: "1500",
      lines: { create: { description: "تصميم", qty: "1", unitPrice: "1500", lineTotal: "1500" } },
    },
  });
  if (status === "CANCELLED") await db.quotation.update({ where: { id: q.id }, data: { status } });
  else if (status !== "DRAFT") {
    await db.$transaction([
      db.$executeRaw`ALTER TABLE "Quotation" DISABLE TRIGGER USER`,
      db.quotation.update({
        where: { id: q.id },
        data: {
          status,
          sentAt: new Date(),
          contentHash: "q".repeat(32),
          sentById: "staff",
          billToNameSnapshot: "x",
          replacedById,
          ...(status === "ACCEPTED" ? { acceptedAt: new Date(), decidedById: "staff" } : {}),
          ...(status === "REJECTED" ? { rejectedAt: new Date(), rejectReason: "غالي", decidedById: "staff" } : {}),
        },
      }),
      db.$executeRaw`ALTER TABLE "Quotation" ENABLE TRIGGER USER`,
    ]);
  }
  return q.id;
}

async function invoice(acc: Ctx, clientId: string, projectId: string | null, amount: string, dueIn = 7) {
  const inv = await db.invoice.create({
    data: {
      clientId,
      projectId,
      subtotal: amount,
      total: amount,
      createdById: acc.userId,
      lines: { create: { description: "زيارة معاينة", qty: "1", unitPrice: amount, lineTotal: amount } },
    },
  });
  await issueInvoice(acc, { invoiceId: inv.id, issueDate: today, dueDate: addDays(today, dueIn) });
  return inv.id;
}

const pdf = async (ctx: Ctx, kind: string, id: string, variant?: string, head = true) => {
  who.ctx = ctx;
  const req = new Request(`http://x/api/pdf/${kind}/${id}${variant ? `?variant=${variant}` : ""}`);
  const res = await (head ? pdfHead : pdfGet)(req, { params: Promise.resolve({ kind, id }) });
  return res;
};
/** 202 (being rendered) means the reader was let in. */
const pdfStatus = async (ctx: Ctx, kind: string, id: string, variant?: string) =>
  (await pdf(ctx, kind, id, variant)).status;

describe("client portal (real Postgres)", () => {
  let acc: Ctx;
  let manager: Ctx;
  let other: Awaited<ReturnType<typeof portalClient>>;

  beforeAll(async () => {
    await db.$queryRaw`SELECT 1`;
    acc = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    other = await portalClient();
  });

  it("an accepted estimate follows its own project's lock only; an unlinked one stays closed with any lock", async () => {
    const c = await portalClient(2);
    const [locked, open] = c.projects as [string, string];
    const accept = async (projectId: string) => {
      const e = await estimate(c.clientId, "ACCEPTED");
      await db.project.update({
        where: { id: projectId },
        data: { acceptedVersionId: e.versionId, estimateId: e.estimateId },
      });
      return e.versionId;
    };
    const ofLocked = await accept(locked);
    const ofOpen = await accept(open);
    const sent = await estimate(c.clientId, "SENT", "لسه من غير مشروع");
    const invoiceId = await invoice(acc, c.clientId, locked, "1000");
    await lockPortal(acc, { projectId: locked, invoiceId, reason: "متأخر", postCard: false });

    expect((await portalEstimate(c.ctx, open)).accepted).toBe(ofOpen);
    expect(await pdfStatus(c.ctx, "estimate", ofOpen)).toBe(202);
    expect(await pdfStatus(c.ctx, "estimate", ofLocked)).toBe(423);
    expect(await pdfStatus(c.ctx, "estimate", sent.versionId)).toBe(423);
    expect(await pdfStatus(c.ctx, "estimate", ofOpen, "internal-costing")).toBe(403);
    expect(await pdfStatus(other.ctx, "estimate", ofOpen)).toBe(404);
  });

  it("home: the section with the latest accepted work, the next unfinished one, and what waits for the client", async () => {
    const c = await portalClient();
    const e = await estimate(c.clientId, "ACCEPTED");
    await db.project.update({
      where: { id: c.projectId },
      data: { acceptedVersionId: e.versionId, estimateId: e.estimateId },
    });

    let home = await portalHome(c.ctx, c.projectId);
    expect(home.stage).toEqual({ current: null, next: "محارة" });
    expect(home.awaiting).toEqual({ unread: 0, estimates: 0, invoices: 0 });

    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    const report = await db.dailyReport.create({
      data: { projectId: c.projectId, authorId: eng.id, workDate: asDbDate(today), submittedAt: new Date() },
    });
    await db.task.create({
      data: {
        projectId: c.projectId,
        assigneeId: eng.id,
        createdById: manager.userId,
        workDate: asDbDate(today),
        title: "محارة داخلية",
        estimateLineId: e.lines[0],
        doneQty: "40",
        status: "DONE",
        completedAt: new Date(),
        dailyReportId: report.id,
      },
    });
    await db.dailyReport.update({
      where: { id: report.id },
      data: { status: "ACCEPTED", reviewedById: manager.userId, reviewedAt: new Date() },
    });
    home = await portalHome(c.ctx, c.projectId);
    expect(home.stage).toEqual({ current: "محارة", next: "دهانات" });
    expect(home.progress).toBe("20");

    const conv = await db.conversation.create({ data: { projectId: c.projectId, kind: "CLIENT" } });
    await db.message.create({ data: { conversationId: conv.id, authorId: manager.userId, body: "أهلا" } });
    const inv = await invoice(acc, c.clientId, c.projectId, "1000.00");
    const sent = await estimate(c.clientId, "SENT", "ملحق");
    await db.paymentMilestone.create({
      data: {
        projectId: c.projectId,
        label: "دفعة الدهانات",
        amount: "5000.00",
        dueDate: asDbDate(addDays(today, 30)),
      },
    });
    home = await portalHome(c.ctx, c.projectId);
    expect(home.awaiting).toEqual({ unread: 1, estimates: 1, invoices: 1 });
    expect(home.openInvoices[0]).toMatchObject({ id: inv, open: "1000.00", dueDate: addDays(today, 7) });
    expect(home.nextMilestone).toEqual({ label: "دفعة الدهانات", amount: "5000.00", dueDate: addDays(today, 30) });
    expect(sent.versionId).toBeTruthy();
    expectPortalSafe(home, { allow: ["unitPrice", "note"] });
  });

  it("estimate: a sent one awaiting a decision is shown beside the accepted one, never a draft or another client's", async () => {
    const c = await portalClient();
    const accepted = await estimate(c.clientId, "ACCEPTED");
    await db.project.update({
      where: { id: c.projectId },
      data: { acceptedVersionId: accepted.versionId, estimateId: accepted.estimateId },
    });
    const sent = await estimate(c.clientId, "SENT", "ملحق السطح");
    const draft = await estimate(c.clientId, "DRAFT", "مسودة");
    const foreign = await estimate(other.clientId, "SENT", "بتاع غيرك");

    const dto = await portalEstimate(c.ctx, c.projectId);
    expect(dto.sent.map((s) => s.versionId)).toEqual([sent.versionId]);
    expect(dto.sent[0]).toMatchObject({ title: "ملحق السطح", total: "90000.00" });
    expect(dto.sent[0]!.sections.map((s) => s.title)).toEqual(["محارة", "دهانات"]);
    expect(dto.accepted).toBe(accepted.versionId);
    expectPortalSafe(dto);
    expect(await code(portalEstimate(c.ctx, other.projectId))).toBe(403);

    for (const id of [sent.versionId, accepted.versionId]) expect(await pdfStatus(c.ctx, "estimate", id)).toBe(202);
    expect(await pdfStatus(c.ctx, "estimate", draft.versionId)).toBe(404);
    expect(await pdfStatus(c.ctx, "estimate", foreign.versionId)).toBe(404);
    for (const v of ["internal-costing", "materials-list", "client-detailed"])
      expect(await pdfStatus(c.ctx, "estimate", sent.versionId, v)).toBe(403);
  });

  it("a client without a project sees their sent estimates, quotations and service invoices on the first page", async () => {
    const c = await portalClient(0);
    const sent = await estimate(c.clientId, "SENT", "مقايسة أولى");
    const q = await quotation(c.clientId, "SENT");
    const accepted = await quotation(c.clientId, "ACCEPTED");
    const hidden = [
      await quotation(c.clientId, "DRAFT"),
      await quotation(c.clientId, "CANCELLED"),
      await quotation(c.clientId, "REJECTED"),
      await quotation(c.clientId, "REJECTED", q),
      await quotation(other.clientId, "SENT"),
    ];
    const inv = await invoice(acc, c.clientId, null, "700.00");
    await recordPayment(acc, {
      clientId: c.clientId,
      amount: "300.00",
      method: "CASH",
      receivedAt: today,
      clientMutationId: randomUUID(),
    });
    const theirs = await invoice(acc, other.clientId, null, "999.00");

    const d = await portalDocuments(c.ctx);
    expect(d.quotations.map((x) => x.id).sort()).toEqual([q, accepted].sort());
    expect(d.estimates.map((x) => x.versionId)).toEqual([sent.versionId]);
    expect(d.invoices).toHaveLength(1);
    expect(d.invoices[0]).toMatchObject({ id: inv, total: "700.00", paid: "300.00", open: "400.00" });
    expect(d.payments).toMatchObject([{ amount: "300.00", method: "CASH" }]);
    expectPortalSafe(d, { allow: ["unitPrice"] });

    expect(await pdfStatus(c.ctx, "quotation", q)).toBe(202);
    for (const id of hidden) expect(await pdfStatus(c.ctx, "quotation", id)).toBe(404);
    expect(await pdfStatus(c.ctx, "invoice", inv)).toBe(202);
    expect(await pdfStatus(c.ctx, "invoice", theirs)).toBe(404);
    expect(await pdfStatus(c.ctx, "payslip", inv)).toBe(403);
  });

  it("invoices: the project page keeps to its project; service invoices are in the client's own section", async () => {
    const c = await portalClient();
    const own = await invoice(acc, c.clientId, c.projectId, "1000.00");
    const service = await invoice(acc, c.clientId, null, "250.00");
    expect((await portalInvoices(c.ctx, c.projectId)).invoices.map((i) => i.id)).toEqual([own]);
    expect((await portalDocuments(c.ctx)).invoices.map((i) => i.id)).toEqual([service]);
    expect(await code(portalInvoices(c.ctx, other.projectId))).toBe(403);
    expect(await code(portalHome(c.ctx, other.projectId))).toBe(403);
    expect(await code(portalLockState(c.ctx, other.projectId))).toBe(403);
    expect(await code(portalDocuments(manager))).toBe(403);
  });

  it("lock: every data route answers 423 with the invoice; only the lock's invoice PDF opens", async () => {
    const c = await portalClient(2);
    const [locked, open] = c.projects as [string, string];
    const due = await invoice(acc, c.clientId, locked, "4000.00");
    const second = await invoice(acc, c.clientId, locked, "100.00", 20);
    const elsewhere = await invoice(acc, c.clientId, open, "200.00");
    const service = await invoice(acc, c.clientId, null, "300.00");
    const sent = await estimate(c.clientId, "SENT");
    const q = await quotation(c.clientId, "SENT");
    expect(await portalClientLock(c.ctx)).toBeNull();
    await lockPortal(acc, { projectId: locked, invoiceId: due, message: "برجاء السداد", reason: "متأخر في السداد" });

    const answer = toProblem(await portalHome(c.ctx, locked).catch((e: unknown) => e));
    expect(answer.status).toBe(423);
    const number = (await db.invoice.findUniqueOrThrow({ where: { id: due } })).number;
    expect(answer.body.details).toMatchObject({
      invoiceId: due,
      invoiceNumber: number,
      amountDue: "4000.00",
      dueDate: addDays(today, 7),
      message: "برجاء السداد",
    });
    for (const read of [
      () => portalInvoices(c.ctx, locked),
      () => portalEstimate(c.ctx, locked),
      () => portalDocuments(c.ctx),
    ])
      expect(await code(read())).toBe(423);
    expect(await portalClientLock(c.ctx)).toEqual({ projectId: locked });
    // the other project stays open, without the documents that are locked with the client
    expect(await code(portalHome(c.ctx, open))).toBe(200);
    expect((await portalEstimate(c.ctx, open)).sent).toEqual([]);
    expect((await portalHome(c.ctx, open)).awaiting.estimates).toBe(0);

    expect(await pdfStatus(c.ctx, "invoice", due)).toBe(202);
    expect(await pdfStatus(c.ctx, "invoice", elsewhere)).toBe(202);
    for (const [kind, id] of [
      ["invoice", second],
      ["invoice", service],
      ["estimate", sent.versionId],
      ["quotation", q],
    ] as const)
      expect(await pdfStatus(c.ctx, kind, id), `${kind} ${id}`).toBe(423);
    const body = await (await pdf(c.ctx, "quotation", q, undefined, false)).json();
    expect(body).toMatchObject({ ok: false, details: { invoiceId: due, amountDue: "4000.00" } });
    // somebody else's ids are "not found", locked or not
    expect(await pdfStatus(other.ctx, "quotation", q)).toBe(404);
    expect(await pdfStatus(other.ctx, "invoice", due)).toBe(404);
    expect(await pdfStatus(other.ctx, "estimate", sent.versionId)).toBe(404);
  });
});
