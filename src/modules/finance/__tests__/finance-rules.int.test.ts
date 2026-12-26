/**
 * Business rules found by the money audit (docs/modules/09 "Portal lock" acceptance: "Recording a payment that fully
 * covers the due invoice unlocks immediately"). Each test fails on the code as it was before the fix.
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { addDays, todayCairo } from "@/lib/time";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { portalInvoices, portalLockState } from "@/modules/portal/repo";
import { evaluateProject, lockPortal } from "../lock";
import { allocateCredit, createManualInvoice, recordPayment, voidPayment } from "../payments";
import { issueInvoice } from "../service";

describe("client finance rules (real Postgres)", () => {
  let acc: Ctx;
  const today = todayCairo();

  /** A client with a portal user and one project (its own, so the tests never share invoices). */
  const world = async () => {
    const user = await buildUser(db, { role: "CLIENT" });
    const p = await buildProject(db, { members: [{ userId: user.id, role: "CLIENT" }] });
    await db.client.update({ where: { id: p.client.id }, data: { portalUserId: user.id } });
    await db.conversation.createMany({
      data: [
        { projectId: p.project.id, kind: "CLIENT" },
        { projectId: p.project.id, kind: "INTERNAL" },
      ],
      skipDuplicates: true,
    });
    const ctx: Ctx = { userId: user.id, role: "CLIENT", clientId: p.client.id, projectIds: [p.project.id] };
    return { clientId: p.client.id, projectId: p.project.id, ctx, userId: user.id };
  };
  const invoice = async (projectId: string, amount: string, dueDate: string | null) => {
    const { invoiceId } = await createManualInvoice(acc, {
      projectId,
      lines: [{ description: "بند", qty: "1", unitPrice: amount }],
    });
    const issueDate = dueDate && dueDate < today ? addDays(dueDate, -5) : today;
    await issueInvoice(acc, { invoiceId, issueDate, dueDate });
    return invoiceId;
  };
  const pay = (clientId: string, amount: string, extra: Record<string, unknown> = {}) =>
    recordPayment(acc, {
      clientId,
      amount,
      method: "CASH",
      receivedAt: today,
      clientMutationId: randomUUID(),
      ...extra,
    });
  const paid = async (invoiceId: string) => {
    const i = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    return [i.status, i.paidAmount.toFixed(2)];
  };

  beforeAll(async () => {
    acc = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
  });

  it("the client pays what the lock card asks for: the portal opens, even with an older invoice still open", async () => {
    const w = await world();
    const older = await invoice(w.projectId, "3000", addDays(today, -10));
    const shown = await invoice(w.projectId, "2000", addDays(today, -4));
    await lockPortal(acc, {
      projectId: w.projectId,
      invoiceId: shown,
      reason: "متأخر",
      message: null,
      postCard: false,
    });
    expect((await portalLockState(w.ctx, w.projectId))?.amountDue).toBe("2000.00");
    const r = await pay(w.clientId, "2000.00");
    expect(await paid(shown)).toEqual(["PAID", "2000.00"]);
    expect(await paid(older)).toEqual(["ISSUED", "0.00"]);
    expect(r.released).toEqual([w.projectId]);
    expect(await portalLockState(w.ctx, w.projectId)).toBeNull();
    // what is left over after the locked invoice still goes to the oldest due first
    const second = await invoice(w.projectId, "500", addDays(today, 30));
    await pay(w.clientId, "3200.00");
    expect(await paid(older)).toEqual(["PAID", "3000.00"]);
    expect(await paid(second)).toEqual(["PARTIALLY_PAID", "200.00"]);
  });

  it("the portal shows each project its own share of a payment, not the whole payment", async () => {
    const w = await world();
    const other = await db.project.create({
      data: {
        code: `PRJ-T-${randomUUID().slice(0, 6)}`,
        name: "شقة تانية",
        clientId: w.clientId,
        lat: "30.1",
        lng: "31.6",
        status: "ACTIVE",
      },
    });
    await db.projectMember.create({ data: { projectId: other.id, userId: w.userId, role: "CLIENT" } });
    await db.conversation.createMany({
      data: [{ projectId: other.id, kind: "CLIENT" }],
      skipDuplicates: true,
    });
    const ctx: Ctx = { ...w.ctx, projectIds: [w.projectId, other.id] };
    await invoice(w.projectId, "1000", addDays(today, 5));
    await invoice(other.id, "500", addDays(today, 6));
    await pay(w.clientId, "1500.00");
    const a = await portalInvoices(ctx, w.projectId);
    const b = await portalInvoices(ctx, other.id);
    expect(a.payments.map((p) => p.amount)).toEqual(["1000.00"]);
    expect(b.payments.map((p) => p.amount)).toEqual(["500.00"]);
  });

  it("credit left on a payment can go back to an invoice the same payment already paid part of", async () => {
    const w = await world();
    const inv = await invoice(w.projectId, "10000", addDays(today, 10));
    const first = await pay(w.clientId, "3000.00");
    const big = await pay(w.clientId, "9000.00"); // 7000 closes the invoice, 2000 stays as credit
    expect(big.allocated).toBe("7000.00");
    await voidPayment(acc, { paymentId: first.paymentId, reason: "الشيك رجع" });
    expect(await paid(inv)).toEqual(["PARTIALLY_PAID", "7000.00"]);
    await allocateCredit(acc, { paymentId: big.paymentId });
    expect(await paid(inv)).toEqual(["PARTIALLY_PAID", "9000.00"]);
    // the client sees one payment row for it, with the invoice named once
    const rows = (await portalInvoices(w.ctx, w.projectId)).payments;
    expect(rows.map((p) => [p.amount, p.invoices.length])).toEqual([["9000.00", 1]]);
    // voiding it takes both parts back
    await voidPayment(acc, { paymentId: big.paymentId, reason: "تسجيل غلط" });
    expect(await paid(inv)).toEqual(["ISSUED", "0.00"]);
  });

  it("an open lock suggestion follows the invoice: the amount and the days are refreshed", async () => {
    const w = await world();
    const inv = await invoice(w.projectId, "1000", addDays(today, -10));
    await evaluateProject(w.projectId);
    const open = () =>
      db.lockSuggestion.findFirstOrThrow({ where: { projectId: w.projectId, invoiceId: inv, status: "OPEN" } });
    expect(await open()).toMatchObject({ detail: { open: "1000.00", daysOverdue: 10 } });
    await pay(w.clientId, "400.00");
    expect(await open()).toMatchObject({ detail: { open: "600.00", daysOverdue: 10 } });
    await evaluateProject(w.projectId, new Date(Date.now() + 3 * 86_400_000));
    expect(await open()).toMatchObject({ detail: { open: "600.00", daysOverdue: 13 } });
    expect(await db.lockSuggestion.count({ where: { projectId: w.projectId, invoiceId: inv } })).toBe(1);
  });

  it("a recorded payment tells the rest of the office once: the owner, not the accountant who typed it", async () => {
    const w = await world();
    const owner = await buildUser(db, { role: "OWNER" });
    await invoice(w.projectId, "1000", addDays(today, 5));
    const input = {
      clientId: w.clientId,
      amount: "1000.00",
      method: "CASH",
      receivedAt: today,
      clientMutationId: randomUUID(),
    };
    await recordPayment(acc, input);
    await recordPayment(acc, input); // a replay sends nothing again
    const sent = await db.notification.findMany({
      where: { type: "payment.recorded", userId: { in: [owner.id, acc.userId] } },
    });
    expect(sent.map((n) => n.userId)).toEqual([owner.id]);
    const client = await db.client.findUniqueOrThrow({ where: { id: w.clientId } });
    expect(sent[0]).toMatchObject({ url: "/finance/payments" });
    expect(sent[0]!.body).toContain(client.name);
  });
});
