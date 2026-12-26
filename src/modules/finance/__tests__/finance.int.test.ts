import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { addDays, asDbDate, todayCairo } from "@/lib/time";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { messagesPage } from "@/modules/chat/repo";
import { sendMessage } from "@/modules/chat/service";
import { zipEntries } from "@/modules/media/gallery";
import {
  portalEstimate,
  portalFeed,
  portalGallery,
  portalHome,
  portalInvoices,
  portalLockState,
} from "@/modules/portal/repo";
import { issueInvoice } from "../service";
import { dismissSuggestion, evaluateProject, lockPortal, setOverride, unlockPortal } from "../lock";
import {
  allocateCredit,
  createManualInvoice,
  createMilestoneInvoice,
  recordPayment,
  voidInvoice,
  voidPayment,
} from "../payments";
import { projectPosition } from "../position";
import { receiptFor } from "./receipt";

const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return { status: 200, code: "OK", details: null as unknown };
  } catch (e) {
    const x = toProblem(e);
    return { status: x.status, code: x.body.code, details: (x.body as { details?: unknown }).details };
  }
};

describe("client finance, portal lock, portal (real Postgres)", () => {
  let acc: Ctx;
  let manager: Ctx;
  let client: Ctx;
  let projectId: string;
  let clientId: string;
  let m1: string;
  let m2: string;
  const today = todayCairo();

  const issue = async (invoiceId: string, dueDate: string) => {
    // an overdue invoice is issued in the past (the due date never precedes the issue date)
    const issueDate = dueDate < today ? addDays(dueDate, -5) : today;
    await issueInvoice(acc, { invoiceId, issueDate, dueDate });
    return invoiceId;
  };
  const pay = (amount: string, extra: Record<string, unknown> = {}) =>
    recordPayment(acc, {
      clientId,
      amount,
      method: "CASH",
      receivedAt: today,
      clientMutationId: randomUUID(),
      ...extra,
    });

  beforeAll(async () => {
    acc = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    const cu = await buildUser(db, { role: "CLIENT" });
    const p = await buildProject(db, { members: [{ userId: cu.id, role: "CLIENT" }] });
    projectId = p.project.id;
    clientId = p.client.id;
    await db.client.update({ where: { id: clientId }, data: { portalUserId: cu.id } });
    client = { userId: cu.id, role: "CLIENT", clientId, projectIds: [projectId] };
    await db.conversation.createMany({
      data: [
        { projectId, kind: "CLIENT" },
        { projectId, kind: "INTERNAL" },
      ],
      skipDuplicates: true,
    });
    m1 = (
      await db.paymentMilestone.create({ data: { projectId, label: "دفعة التعاقد", amount: "10000.00", sortOrder: 1 } })
    ).id;
    m2 = (
      await db.paymentMilestone.create({ data: { projectId, label: "دفعة المحارة", amount: "5000.00", sortOrder: 2 } })
    ).id;
  });

  it("portal home: an invoiced milestone is an open invoice, not a second 'next payment'", async () => {
    // its own client, so the payments of the other tests never reach this invoice
    const user = await buildUser(db, { role: "CLIENT" });
    const p = await buildProject(db, { members: [{ userId: user.id, role: "CLIENT" }] });
    await db.client.update({ where: { id: p.client.id }, data: { portalUserId: user.id } });
    const ctx: Ctx = { userId: user.id, role: "CLIENT", clientId: p.client.id, projectIds: [p.project.id] };
    const [first] = await db.paymentMilestone.createManyAndReturn({
      data: [
        { projectId: p.project.id, label: "دفعة التعاقد", amount: "10000.00", sortOrder: 1 },
        { projectId: p.project.id, label: "دفعة المحارة", amount: "5000.00", sortOrder: 2 },
      ],
    });
    expect((await portalHome(ctx, p.project.id)).nextMilestone?.label).toBe("دفعة التعاقد");
    const { invoiceId } = await createMilestoneInvoice(acc, { milestoneId: first!.id });
    // a draft is internal: the client still sees the milestone as upcoming
    expect((await portalHome(ctx, p.project.id)).nextMilestone?.label).toBe("دفعة التعاقد");
    await issue(invoiceId, addDays(today, 7));
    const home = await portalHome(ctx, p.project.id);
    expect(home.openInvoices.map((i) => i.id)).toEqual([invoiceId]);
    expect(home.nextMilestone?.label).toBe("دفعة المحارة");
    expect(home.waitingChangeOrders).toBe(0);
    expect(home.photos).toEqual([]);
  });

  it("milestone invoices: one live invoice per milestone; manual invoices; void only without payments", async () => {
    const a = (await createMilestoneInvoice(acc, { milestoneId: m1 })).invoiceId;
    expect((await status(createMilestoneInvoice(acc, { milestoneId: m1 }))).code).toBe("MILESTONE_INVOICED");
    expect((await status(createMilestoneInvoice(manager, { milestoneId: m2 }))).status).toBe(403);
    await issue(a, addDays(today, -10)); // already overdue
    const extra = (
      await createManualInvoice(acc, { projectId, lines: [{ description: "باب إضافي", qty: "1", unitPrice: "1500" }] })
    ).invoiceId;
    await issue(extra, addDays(today, 5));
    const v = (
      await createManualInvoice(acc, { projectId, lines: [{ description: "غلط", qty: "1", unitPrice: "100" }] })
    ).invoiceId;
    await issue(v, addDays(today, 5));
    expect((await status(voidInvoice(acc, { invoiceId: v, reason: "x" }))).status).toBe(422);
    await voidInvoice(acc, { invoiceId: v, reason: "اتعملت بالغلط" });
    expect((await db.invoice.findUniqueOrThrow({ where: { id: v } })).status).toBe("VOID");
  });

  it("payments: oldest due first, partial then full, credit kept and allocated later, idempotent, void reopens", async () => {
    const inv = await db.invoice.findMany({ where: { projectId, status: "ISSUED" }, orderBy: { dueDate: "asc" } });
    const [old, newer] = inv;
    const cmid = randomUUID();
    const receipt = await receiptFor(acc);
    const r1 = await recordPayment(acc, {
      clientId,
      amount: "4000.00",
      method: "INSTAPAY",
      receiptAssetId: receipt,
      reference: "IP-1",
      receivedAt: today,
      clientMutationId: cmid,
    });
    expect(
      (
        await recordPayment(acc, {
          clientId,
          amount: "4000.00",
          method: "INSTAPAY",
          receiptAssetId: receipt,
          receivedAt: today,
          clientMutationId: cmid,
        })
      ).replay,
    ).toBe(true);
    expect(await db.clientPayment.count({ where: { clientMutationId: cmid } })).toBe(1);
    let a = await db.invoice.findUniqueOrThrow({ where: { id: old!.id } });
    expect([a.status, a.paidAmount.toFixed(2)]).toEqual(["PARTIALLY_PAID", "4000.00"]);
    // 7000: 6000 closes the old one, 1000 goes to the newer one (oldest due first)
    await pay("7000.00");
    a = await db.invoice.findUniqueOrThrow({ where: { id: old!.id } });
    const b = await db.invoice.findUniqueOrThrow({ where: { id: newer!.id } });
    expect([a.status, b.status, b.paidAmount.toFixed(2)]).toEqual(["PAID", "PARTIALLY_PAID", "1000.00"]);
    // 1000 more than what is open stays as credit
    const big = await pay("1500.00");
    expect(big.allocated).toBe("500.00");
    const later = (
      await createManualInvoice(acc, { projectId, lines: [{ description: "شباك", qty: "1", unitPrice: "800" }] })
    ).invoiceId;
    await issue(later, addDays(today, 20));
    await allocateCredit(acc, { paymentId: big.paymentId });
    expect((await db.invoice.findUniqueOrThrow({ where: { id: later } })).paidAmount.toFixed(2)).toBe("800.00");
    // void the first payment: the old invoice reopens
    await voidPayment(acc, { paymentId: r1.paymentId, reason: "التحويل اترد" });
    a = await db.invoice.findUniqueOrThrow({ where: { id: old!.id } });
    expect([a.status, a.paidAmount.toFixed(2)]).toEqual(["PARTIALLY_PAID", "6000.00"]);
    // explicit split cannot exceed what is open
    expect((await status(pay("100.00", { allocations: [{ invoiceId: old!.id, amount: "99999.00" }] }))).code).toBe(
      "VALIDATION",
    );
  });

  it("DB: allocations never exceed the invoice total, even bypassing the service", async () => {
    const inv = await db.invoice.findFirstOrThrow({ where: { projectId, status: "PARTIALLY_PAID" } });
    const p = await db.clientPayment.create({
      data: { clientId, amount: "50000.00", method: "CASH", receivedAt: new Date(), recordedById: acc.userId },
    });
    await expect(
      db.paymentAllocation.create({ data: { paymentId: p.id, invoiceId: inv.id, amount: "49999.00" } }),
    ).rejects.toThrow(/exceed/);
  });

  it("lock rules suggest, never lock; dismiss snoozes; lock → portal 423 everywhere; partial keeps it; full payment unlocks", async () => {
    // spend more than collected
    await db.projectCostEntry.create({
      data: { projectId, source: "OTHER", sourceId: randomUUID(), amount: "40000.00", occurredAt: new Date() },
    });
    const pos = await projectPosition(projectId);
    expect(pos.position.isNegative()).toBe(true);
    const r = await evaluateProject(projectId);
    expect(r.created).toBeGreaterThanOrEqual(1); // payments already evaluated the overdue invoice
    const rules = (
      await db.lockSuggestion.findMany({ where: { projectId, status: "OPEN" }, select: { rule: true } })
    ).map((x) => x.rule);
    expect(rules.sort()).toEqual(["NEGATIVE_POSITION", "OVERDUE_INVOICE"]);
    expect(await db.portalLock.count({ where: { projectId } })).toBe(0); // never an automatic lock
    expect((await evaluateProject(projectId)).created).toBe(0); // deduped
    const neg = await db.lockSuggestion.findFirstOrThrow({
      where: { projectId, rule: "NEGATIVE_POSITION", status: "OPEN" },
    });
    await dismissSuggestion(acc, { suggestionId: neg.id, reason: "العميل وعد يدفع الأسبوع ده" });
    expect((await evaluateProject(projectId)).created).toBe(0); // snoozed
    const overdue = await db.lockSuggestion.findFirstOrThrow({
      where: { projectId, rule: "OVERDUE_INVOICE", status: "OPEN" },
    });
    expect((await status(lockPortal(manager, { projectId, invoiceId: overdue.invoiceId! }))).status).toBe(403);
    await lockPortal(acc, {
      reason: "متأخر",
      projectId,
      invoiceId: overdue.invoiceId!,
      suggestionId: overdue.id,
      message: "برجاء سداد الدفعة",
    });
    expect((await status(lockPortal(acc, { projectId, invoiceId: overdue.invoiceId!, reason: "متأخر" }))).code).toBe(
      "ALREADY_LOCKED",
    );

    // the client sees only the lock card; every portal read answers 423 with the invoice payload
    const card = await portalLockState(client, projectId);
    expect(card).toMatchObject({ invoiceId: overdue.invoiceId, amountDue: "4000.00", message: "برجاء سداد الدفعة" });
    const conv = await db.conversation.findUniqueOrThrow({ where: { projectId_kind: { projectId, kind: "CLIENT" } } });
    for (const call of [
      () => portalHome(client, projectId),
      () => portalInvoices(client, projectId),
      () => portalEstimate(client, projectId),
      () => portalGallery(client, projectId),
      () => portalFeed(client, projectId),
      () => zipEntries(client, { projectId }),
      () => messagesPage(client, conv.id),
      () => sendMessage(client, { conversationId: conv.id, body: "مرحبا", clientMutationId: randomUUID() }),
    ]) {
      const s = await status(call());
      expect(s.status).toBe(423);
      expect(s.details).toMatchObject({ invoiceId: overdue.invoiceId });
    }
    // staff still work
    expect((await messagesPage(manager, conv.id)).messages.length).toBeGreaterThan(0); // the invoice card

    // a partial payment keeps the lock
    await pay("1000.00");
    expect(await portalLockState(client, projectId)).not.toBeNull();
    // the hidden override opens it until a date, then clears
    await setOverride(acc, { projectId, until: addDays(today, 3) });
    expect(await portalLockState(client, projectId)).toBeNull();
    await setOverride(acc, { projectId, until: null });
    expect(await portalLockState(client, projectId)).not.toBeNull();
    // the rest pays the lock's invoice → unlocked at once by the payment
    const r2 = await pay("3000.00");
    expect(r2.released).toContain(projectId);
    expect(await portalLockState(client, projectId)).toBeNull();
    const lock = await db.portalLock.findFirstOrThrow({ where: { projectId } });
    expect(lock.releasedByPaymentId).toBe(r2.paymentId);
    expect((await portalHome(client, projectId)).project.id).toBe(projectId);
    // manual lock/unlock with a reason
    const fresh = (
      await createManualInvoice(acc, { projectId, lines: [{ description: "رخام", qty: "2", unitPrice: "900" }] })
    ).invoiceId;
    await issue(fresh, addDays(today, 7));
    await lockPortal(acc, { projectId, invoiceId: fresh, reason: "متأخر", postCard: false });
    expect((await status(unlockPortal(acc, { projectId, reason: "x" }))).status).toBe(422);
    await unlockPortal(acc, { projectId, reason: "اتفاق مع المالك" });
    expect(await portalLockState(client, projectId)).toBeNull();
    await expect(db.portalLock.delete({ where: { id: lock.id } })).rejects.toThrow(/immutable/);
  });

  it("portal reads are client-safe and scoped", async () => {
    const other = await buildUser(db, { role: "CLIENT" });
    const otherCtx: Ctx = { userId: other.id, role: "CLIENT", clientId: randomUUID(), projectIds: [] };
    expect([403, 404]).toContain((await status(portalInvoices(otherCtx, projectId))).status);
    const inv = await portalInvoices(client, projectId);
    expect(inv.invoices.every((i) => ["ISSUED", "PARTIALLY_PAID", "PAID"].includes(i.status))).toBe(true);
    expect(JSON.stringify(inv)).not.toMatch(/recordedBy|voidReason|createdById|cost/i);
    expect(asDbDate(today)).toBeInstanceOf(Date);
  });

  it("review fixes: lock only on an open invoice; unlock then payment; replay result; closed suggestions stay closed", async () => {
    // a fresh invoice so earlier tests' state does not matter
    const inv = (
      await createManualInvoice(acc, { projectId, lines: [{ description: "شباك إضافي", qty: "1", unitPrice: "700" }] })
    ).invoiceId;
    await issue(inv, addDays(today, -10));
    const active = await db.portalLock.findFirst({ where: { projectId, releasedAt: null } });
    if (active) await unlockPortal(acc, { projectId, reason: "بداية الاختبار" });
    await lockPortal(acc, { projectId, invoiceId: inv, reason: "متأخر", message: null, postCard: false });
    // the accountant opens it by hand; a full payment afterwards still succeeds (the release is skipped)
    await unlockPortal(acc, { projectId, reason: "وعد بالسداد" });
    const cmid = randomUUID();
    const r = await recordPayment(acc, {
      clientId,
      amount: "700.00",
      method: "CASH",
      receivedAt: today,
      allocations: [{ invoiceId: inv, amount: "700.00" }],
      clientMutationId: cmid,
    });
    expect(r.allocated).toBe("700.00");
    expect((await db.invoice.findUniqueOrThrow({ where: { id: inv } })).status).toBe("PAID");
    // a replay returns the original result; the same id with another payload is refused
    const again = await recordPayment(acc, {
      clientId,
      amount: "700.00",
      method: "CASH",
      receivedAt: today,
      clientMutationId: cmid,
    });
    expect(again).toMatchObject({ paymentId: r.paymentId, replay: true, allocated: "700.00" });
    expect(
      (
        await status(
          recordPayment(acc, { clientId, amount: "1.00", method: "CASH", receivedAt: today, clientMutationId: cmid }),
        )
      ).code,
    ).toBe("DUPLICATE_MUTATION");
    expect((await status(pay("0"))).status).toBe(422);
    // a paid invoice cannot be shown on a lock: refused by the service, and by the DB when bypassed
    expect(
      (await status(lockPortal(acc, { projectId, invoiceId: inv, reason: "متأخر", postCard: false }))).status,
    ).toBe(422);
    await expect(
      db.portalLock.create({ data: { projectId, rule: "MANUAL", invoiceId: inv, lockedById: acc.userId } }),
    ).rejects.toThrow(/open invoice/);
    // a dismissed suggestion keeps its snooze: the nightly evaluation cannot resolve it, nor can a bypass reopen it
    const overdue = (
      await createManualInvoice(acc, { projectId, lines: [{ description: "متأخرة", qty: "1", unitPrice: "300" }] })
    ).invoiceId;
    await issue(overdue, addDays(today, -20));
    await evaluateProject(projectId);
    const sug = await db.lockSuggestion.findFirstOrThrow({
      where: { projectId, invoiceId: overdue, status: "OPEN" },
    });
    await dismissSuggestion(acc, { suggestionId: sug.id, reason: "العميل اتصل" });
    expect((await status(dismissSuggestion(acc, { suggestionId: sug.id, reason: "تاني" }))).code).toBe(
      "SUGGESTION_CLOSED",
    );
    await pay("300.00", { allocations: [{ invoiceId: overdue, amount: "300.00" }] }); // condition clears
    await evaluateProject(projectId);
    expect((await db.lockSuggestion.findUniqueOrThrow({ where: { id: sug.id } })).status).toBe("DISMISSED");
    await expect(
      db.lockSuggestion.update({ where: { id: sug.id }, data: { status: "OPEN", closedAt: null } }),
    ).rejects.toThrow(/immutable/);
  });
});
