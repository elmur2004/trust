/**
 * Completion items of client finance (docs/modules/09): receipts, the editable split, money without an open invoice,
 * the invoice page, payment requests, milestones by hand, the lock by hand and who hears about it, the position
 * trend and cancelled projects.
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { addDays, todayCairo } from "@/lib/time";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { buildInvoicePdfData } from "@/modules/quotations/pdf-data";
import { invoicePdfKey } from "@/pdf/keys";
import { dismissSuggestion, evaluateProject, lockPortal, setOverride, unlockPortal } from "../lock";
import { deleteMilestone, saveMilestone } from "../milestones";
import {
  applyCreditToInvoice,
  attachPaymentReceipt,
  createManualInvoice,
  createMilestoneInvoice,
  recordPayment,
  requestPayment,
  voidInvoice,
  voidPayment,
} from "../payments";
import { positionTrend, projectPosition } from "../position";
import { clientMoney, getInvoice, listPayments, projectFinance, searchPaymentClients } from "../repo";
import { issueInvoice } from "../service";
import { receiptFor } from "./receipt";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    const x = toProblem(e);
    const d = (x.body as { details?: { message?: string }[] }).details;
    return d?.[0]?.message ?? x.body.code;
  }
};

describe("client finance completion (real Postgres)", () => {
  let acc: Ctx;
  let acc2: Ctx;
  let managerId: string;
  const today = todayCairo();

  const world = async (status: "ACTIVE" | "CANCELLED" | "CLOSED" | "HANDED_OVER" = "ACTIVE") => {
    const user = await buildUser(db, { role: "CLIENT" });
    const p = await buildProject(db, { members: [{ userId: user.id, role: "CLIENT" }] });
    await db.client.update({ where: { id: p.client.id }, data: { portalUserId: user.id } });
    // only a project that never started can be cancelled, so that one is planned from the beginning
    const projectId =
      status === "CANCELLED"
        ? (
            await db.project.create({
              data: {
                code: `PRJ-T-${randomUUID().slice(0, 8)}`,
                name: "مشروع ملغي",
                clientId: p.client.id,
                lat: "30.1",
                lng: "31.6",
                status: "PLANNED",
              },
            })
          ).id
        : p.project.id;
    if (status !== "ACTIVE") await db.project.update({ where: { id: projectId }, data: { status } });
    await db.conversation.createMany({
      data: [{ projectId, kind: "CLIENT" }],
      skipDuplicates: true,
    });
    return { clientId: p.client.id, projectId, userId: user.id, name: p.client.name };
  };
  const invoice = async (projectId: string, amount: string, dueDate = addDays(today, 7)) => {
    const { invoiceId } = await createManualInvoice(acc, {
      projectId,
      lines: [{ description: "بند", qty: "1", unitPrice: amount }],
    });
    const issueDate = dueDate < today ? addDays(dueDate, -5) : today;
    await issueInvoice(acc, { invoiceId, issueDate, dueDate });
    return invoiceId;
  };
  const input = (clientId: string, amount: string, extra: Record<string, unknown> = {}) => ({
    clientId,
    amount,
    method: "CASH",
    receivedAt: today,
    clientMutationId: randomUUID(),
    ...extra,
  });
  const notices = async (userId: string) =>
    (
      await db.notification.findMany({
        where: { userId, type: { startsWith: "portal." } },
        orderBy: { createdAt: "asc" },
        select: { type: true, url: true },
      })
    ).map((n) => `${n.type} ${n.url}`);

  beforeAll(async () => {
    acc = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    acc2 = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    managerId = (await buildUser(db, { role: "MANAGER" })).id;
  });

  it("a transfer, InstaPay or cheque needs its receipt; cash does not; a receipt is used once", async () => {
    const w = await world();
    for (const method of ["BANK_TRANSFER", "INSTAPAY", "CHEQUE"])
      expect(await code(recordPayment(acc, input(w.clientId, "100", { method })))).toBe("PAYMENT_RECEIPT_REQUIRED");
    expect(await code(recordPayment(acc, input(w.clientId, "100")))).toBe("OK");
    const receiptAssetId = await receiptFor(acc);
    // somebody else's untied upload is not this accountant's receipt
    expect(await code(recordPayment(acc2, input(w.clientId, "100", { method: "CHEQUE", receiptAssetId })))).toBe(
      "RECEIPT_INVALID",
    );
    const i = input(w.clientId, "100", { method: "CHEQUE", receiptAssetId });
    expect(await code(recordPayment(acc, i))).toBe("OK");
    expect(await code(recordPayment(acc, i))).toBe("OK"); // a replay
    expect(await code(recordPayment(acc, input(w.clientId, "100", { receiptAssetId })))).toBe("RECEIPT_INVALID");
    const rows = await listPayments(acc, { clientId: w.clientId });
    expect(rows.find((r) => r.method === "CHEQUE")?.receipt).toMatchObject({ id: receiptAssetId, image: false });
  });

  it("the split as chosen: the server refuses what does not add up; an empty split keeps it all as credit", async () => {
    const w = await world();
    const a = await invoice(w.projectId, "1000", addDays(today, 3));
    const b = await invoice(w.projectId, "2000", addDays(today, 9));
    const money = await clientMoney(acc, w.clientId);
    expect(money.invoices.map((i) => [i.id, i.open])).toEqual([
      [a, "1000.00"],
      [b, "2000.00"],
    ]);
    await lockPortal(acc, { projectId: w.projectId, invoiceId: b, reason: "متأخر", postCard: false });
    // the invoice a lock shows is paid first, in the preview as on the server
    expect((await clientMoney(acc, w.clientId)).invoices.map((i) => i.id)).toEqual([b, a]);
    await unlockPortal(acc, { projectId: w.projectId, reason: "خلاص" });
    const split = (xs: [string, string][]) => xs.map(([invoiceId, amount]) => ({ invoiceId, amount }));
    expect(await code(recordPayment(acc, input(w.clientId, "500", { allocations: split([[a, "600"]]) })))).toBe(
      "ALLOCATION_OVER_PAYMENT",
    );
    expect(await code(recordPayment(acc, input(w.clientId, "5000", { allocations: split([[a, "1001"]]) })))).toBe(
      "ALLOCATION_OVER_OPEN",
    );
    const r = await recordPayment(acc, input(w.clientId, "1500", { allocations: split([[b, "1200"]]) }));
    expect(r.allocated).toBe("1200.00");
    const none = await recordPayment(acc, input(w.clientId, "50", { allocations: [] }));
    expect(none.allocated).toBe("0.00");
    expect((await clientMoney(acc, w.clientId)).credit).toBe("350.00");
  });

  it("a client with no invoice yet can pay: it is credit, offered on their next invoice", async () => {
    const w = await world();
    expect((await searchPaymentClients(acc, w.name)).map((c) => c.id)).toContain(w.clientId);
    const r = await recordPayment(acc, input(w.clientId, "3000"));
    expect(r.allocated).toBe("0.00");
    const inv = await invoice(w.projectId, "5000");
    expect((await getInvoice(acc, inv))!.credit).toBe("3000.00");
    const used = await applyCreditToInvoice(acc, { invoiceId: inv });
    expect(used.applied).toBe("3000.00");
    const page = (await getInvoice(acc, inv))!;
    expect([page.status, page.paidAmount, page.open, page.credit]).toEqual([
      "PARTIALLY_PAID",
      "3000.00",
      "2000.00",
      "0.00",
    ]);
    expect(page.payments.map((p) => [p.amount, p.voided])).toEqual([["3000.00", false]]);
    expect(await code(applyCreditToInvoice(acc, { invoiceId: inv }))).toBe("NO_CREDIT");
  });

  it("the invoice page: payments, void reason, and voiding a service invoice without a project", async () => {
    const w = await world();
    const bare = await db.invoice.create({
      data: {
        clientId: w.clientId,
        createdById: acc.userId,
        subtotal: "700",
        total: "700",
        lines: { create: [{ description: "معاينة", qty: "1", unitPrice: "700", lineTotal: "700" }] },
      },
      select: { id: true },
    });
    await issueInvoice(acc, { invoiceId: bare.id });
    const paid = await recordPayment(acc, input(w.clientId, "200"));
    let page = (await getInvoice(acc, bare.id))!;
    expect([page.open, page.canRequest, page.project]).toEqual(["500.00", false, null]);
    expect(await code(voidInvoice(acc, { invoiceId: bare.id, reason: "غلط" }))).toBe("INVOICE_HAS_PAYMENTS");
    await voidPayment(acc, { paymentId: paid.paymentId, reason: "اتسجلت غلط" });
    await voidInvoice(acc, { invoiceId: bare.id, reason: "اتعملت بالغلط" });
    page = (await getInvoice(acc, bare.id))!;
    expect([page.status, page.voidReason]).toEqual(["VOID", "اتعملت بالغلط"]);
    expect(page.payments.map((p) => [p.voided, p.voidReason])).toEqual([[true, "اتسجلت غلط"]]);
  });

  it("a payment request goes to the chat at most once a day, and not while the portal is locked", async () => {
    const w = await world();
    const inv = await invoice(w.projectId, "1000");
    expect((await getInvoice(acc, inv))!.canRequest).toBe(true);
    await requestPayment(acc, { invoiceId: inv });
    expect(await code(requestPayment(acc, { invoiceId: inv }))).toBe("REQUESTED_TODAY");
    expect((await getInvoice(acc, inv))!.requestedToday).toBe(true);
    expect(await db.auditLog.count({ where: { action: "invoice.requestPayment", entityId: inv } })).toBe(1);
    const other = await invoice(w.projectId, "500");
    await lockPortal(acc, { projectId: w.projectId, invoiceId: other, reason: "متأخر", postCard: false });
    expect(await code(requestPayment(acc, { invoiceId: other }))).toBe("PORTAL_LOCKED_REQUEST");
    expect((await getInvoice(acc, other))!.canRequest).toBe(false);
  });

  it("milestones by hand: add, date, edit and remove while nothing is invoiced", async () => {
    const w = await world();
    const { milestoneId } = await saveMilestone(acc, { projectId: w.projectId, label: "دفعة التعاقد", amount: "4000" });
    await saveMilestone(acc, {
      projectId: w.projectId,
      milestoneId,
      label: "دفعة التعاقد المعدلة",
      amount: "4500",
      dueDate: addDays(today, 10),
    });
    let data = await projectFinance(acc, w.projectId);
    expect(data.milestones.map((m) => [m.label, m.amount, m.dueDate])).toEqual([
      ["دفعة التعاقد المعدلة", "4500.00", addDays(today, 10)],
    ]);
    expect([data.planTotal, data.contract]).toEqual(["4500.00", null]);
    const second = await saveMilestone(acc, { projectId: w.projectId, label: "تانية", amount: "100" });
    await deleteMilestone(acc, { milestoneId: second.milestoneId });
    const { invoiceId } = await createMilestoneInvoice(acc, { milestoneId });
    expect(await code(saveMilestone(acc, { projectId: w.projectId, milestoneId, label: "دفعة", amount: "1" }))).toBe(
      "MILESTONE_INVOICED",
    );
    expect(await code(deleteMilestone(acc, { milestoneId }))).toBe("MILESTONE_INVOICED");
    await issueInvoice(acc, { invoiceId });
    await voidInvoice(acc, { invoiceId, reason: "غلط" });
    // no live invoice any more: it can be edited, but the void invoice keeps naming it
    expect(await code(saveMilestone(acc, { projectId: w.projectId, milestoneId, label: "دفعة", amount: "1" }))).toBe(
      "OK",
    );
    expect(await code(deleteMilestone(acc, { milestoneId }))).toBe("MILESTONE_HAS_HISTORY");
    data = await projectFinance(acc, w.projectId);
    expect(data.milestones).toHaveLength(1);
    const manager: Ctx = { userId: managerId, role: "MANAGER" };
    expect(await code(saveMilestone(manager, { projectId: w.projectId, label: "دفعة", amount: "1" }))).toBe(
      "FORBIDDEN",
    );
  });

  it("lock by hand needs a reason, works inside the dismissal week, and the client and manager are told", async () => {
    const w = await world();
    const inv = await invoice(w.projectId, "1000", addDays(today, -10));
    await evaluateProject(w.projectId);
    const sug = await db.lockSuggestion.findFirstOrThrow({ where: { projectId: w.projectId, status: "OPEN" } });
    await dismissSuggestion(acc, { suggestionId: sug.id, reason: "هيدفع" });
    expect(await code(lockPortal(acc, { projectId: w.projectId, invoiceId: inv, postCard: false }))).toBe(
      "LOCK_REASON",
    );
    await lockPortal(acc, { projectId: w.projectId, invoiceId: inv, reason: "ماردش", postCard: false });
    const lock = await db.portalLock.findFirstOrThrow({ where: { projectId: w.projectId } });
    expect(lock.rule).toBe("MANUAL");
    const page = `/projects/${w.projectId}`;
    const told = [`portal.locked ${page}`];
    expect(await notices(w.userId)).toEqual(told);
    await setOverride(acc, { projectId: w.projectId, until: addDays(today, 3) });
    await setOverride(acc, { projectId: w.projectId, until: addDays(today, 4) }); // still open: nothing new
    await setOverride(acc, { projectId: w.projectId, until: null });
    await unlockPortal(acc, { projectId: w.projectId, reason: "اتفقنا" });
    told.push(`portal.unlocked ${page}`, `portal.locked ${page}`, `portal.unlocked ${page}`);
    expect(await notices(w.userId)).toEqual(told);
    // the hidden override never tells the client until when
    const bodies = await db.notification.findMany({ where: { userId: w.userId, type: "portal.unlocked" } });
    expect(bodies.every((n) => !n.body?.includes(addDays(today, 3)))).toBe(true);
    const mine = (await notices(managerId)).filter((n) => n.includes(w.projectId));
    expect(mine.length).toBeGreaterThanOrEqual(3);
    // released by the payment
    await lockPortal(acc, { projectId: w.projectId, invoiceId: inv, reason: "تاني", postCard: false });
    await recordPayment(acc, input(w.clientId, "1000"));
    expect((await notices(w.userId)).at(-1)).toBe(`portal.unlocked ${page}`);
  });

  it("the position trend ends where the project's position is today", async () => {
    const w = await world();
    await invoice(w.projectId, "1000");
    await recordPayment(acc, input(w.clientId, "1000"));
    const old = new Date();
    old.setUTCMonth(old.getUTCMonth() - 14);
    const cost = (amount: string, occurredAt: Date) =>
      db.projectCostEntry.create({
        data: { projectId: w.projectId, source: "OTHER", sourceId: randomUUID(), amount, occurredAt, note: "t" },
      });
    await cost("300", old);
    await cost("200", new Date());
    const trend = await positionTrend(w.projectId);
    expect(trend).toHaveLength(12);
    expect(trend[0]!.position).toBe("-300.00");
    expect(trend.at(-1)).toEqual({
      month: today.slice(0, 7),
      collected: "1000.00",
      spent: "200.00",
      position: (await projectPosition(w.projectId)).position.toFixed(2),
    });
    expect((await positionTrend()).at(-1)!.month).toBe(today.slice(0, 7));
  });

  it("a cancelled project is not invoiced or planned; a closed or handed-over one still is", async () => {
    const w = await world("CANCELLED");
    const m = await db.paymentMilestone.create({
      data: { projectId: w.projectId, label: "دفعة", amount: "100", sortOrder: 1 },
    });
    expect(await code(createMilestoneInvoice(acc, { milestoneId: m.id }))).toBe("PROJECT_CANCELLED");
    expect(
      await code(
        createManualInvoice(acc, {
          projectId: w.projectId,
          lines: [{ description: "x", qty: "1", unitPrice: "1" }],
        }),
      ),
    ).toBe("PROJECT_CANCELLED");
    expect(await code(saveMilestone(acc, { projectId: w.projectId, label: "دفعة", amount: "1" }))).toBe(
      "PROJECT_CANCELLED",
    );
    expect((await projectFinance(acc, w.projectId)).cancelled).toBe(true);
    for (const status of ["CLOSED", "HANDED_OVER"] as const) {
      const other = await world(status);
      expect(await code(invoice(other.projectId, "100"))).toBe("OK");
    }
  });

  it("the tax number is on the invoice data and makes a new file of an already rendered one", async () => {
    const w = await world();
    const inv = await invoice(w.projectId, "100");
    const before = await invoicePdfKey(db, inv);
    await db.setting.upsert({
      where: { key: "company.taxNo" },
      update: { value: "123-456-789" },
      create: { key: "company.taxNo", value: "123-456-789" },
    });
    expect((await buildInvoicePdfData(db, inv)).company.taxNo).toBe("123-456-789");
    expect(await invoicePdfKey(db, inv)).not.toBe(before);
  });

  it("a receipt is added later once, when the database allows the one change", async () => {
    const w = await world();
    const { paymentId } = await recordPayment(acc, input(w.clientId, "100"));
    const receiptAssetId = await receiptFor(acc);
    await attachPaymentReceipt(acc, { paymentId, receiptAssetId });
    expect((await listPayments(acc, { clientId: w.clientId }))[0]!.receipt?.id).toBe(receiptAssetId);
    expect(await code(attachPaymentReceipt(acc, { paymentId, receiptAssetId: await receiptFor(acc) }))).toBe(
      "RECEIPT_EXISTS",
    );
  });
});
