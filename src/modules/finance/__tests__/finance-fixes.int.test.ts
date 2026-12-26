/**
 * Third review: a voided quotation invoice can be made again (once, however many clicks); the project's finance tab
 * knows which invoice holds the portal lock; money still unused never drops off the payments list.
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { todayCairo } from "@/lib/time";
import { buildProject, buildUser } from "@/test/fixtures/users";
import {
  addQuotationLine,
  createQuotation,
  recordQuotationDecision,
  sendQuotation,
} from "@/modules/quotations/service";
import { lockPortal } from "../lock";
import { createManualInvoice, voidInvoice } from "../payments";
import { getInvoice, listPayments, projectFinance } from "../repo";
import { issueInvoice, reinvoiceQuotation } from "../service";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return toProblem(e).body.code;
  }
};

describe("finance fixes (real Postgres)", () => {
  let acc: Ctx;
  let manager: Ctx;
  const today = todayCairo();

  beforeAll(async () => {
    acc = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
  });

  const client = async () =>
    db.client.create({ data: { code: `CL-F-${randomUUID().slice(0, 6)}`, name: "عميل الفاتورة", phone: "010" } });

  const acceptedQuotation = async () => {
    const c = await client();
    const { quotationId } = await createQuotation(acc, { clientId: c.id, serviceIds: [] });
    await addQuotationLine(acc, { quotationId, description: "تصميم", qty: "2", unitPrice: "1500" });
    await sendQuotation(acc, quotationId);
    const { invoiceId } = await recordQuotationDecision(acc, { quotationId, decision: "ACCEPTED" });
    return { quotationId, invoiceId: invoiceId! };
  };

  it("makes a new draft for a quotation whose invoice was voided, exactly once", async () => {
    const q = await acceptedQuotation();
    expect(await code(reinvoiceQuotation(acc, { quotationId: q.quotationId }))).toBe("QUOTATION_HAS_INVOICE");
    await issueInvoice(acc, { invoiceId: q.invoiceId, issueDate: today });
    expect(await code(reinvoiceQuotation(acc, { quotationId: q.quotationId }))).toBe("QUOTATION_HAS_INVOICE");
    await voidInvoice(acc, { invoiceId: q.invoiceId, reason: "تاريخ غلط" });
    expect((await getInvoice(acc, q.invoiceId))!.canReinvoice).toBe(true);
    expect(await code(reinvoiceQuotation(manager, { quotationId: q.quotationId }))).toBe("FORBIDDEN");

    const clicks = await Promise.all([
      code(reinvoiceQuotation(acc, { quotationId: q.quotationId })),
      code(reinvoiceQuotation(acc, { quotationId: q.quotationId })),
    ]);
    expect(clicks.sort()).toEqual(["OK", "QUOTATION_HAS_INVOICE"]);
    const live = await db.invoice.findMany({
      where: { quotationId: q.quotationId, status: { not: "VOID" } },
      include: { lines: true },
    });
    expect(live).toHaveLength(1);
    expect(live[0]).toMatchObject({ status: "DRAFT" });
    expect(live[0]!.total.toFixed(2)).toBe("3000.00");
    expect(live[0]!.lines).toHaveLength(1);
    expect((await getInvoice(acc, q.invoiceId))!.canReinvoice).toBe(false);
    // and it issues like the first one did
    await issueInvoice(acc, { invoiceId: live[0]!.id, issueDate: today });
    expect((await db.quotation.findUniqueOrThrow({ where: { id: q.quotationId } })).status).toBe("INVOICED");
    expect(await db.auditLog.count({ where: { action: "invoice.create", entityId: live[0]!.id } })).toBe(1);
  });

  it("the finance tab says which invoice is holding the portal closed", async () => {
    const p = await buildProject(db, {});
    const make = async () => {
      const { invoiceId } = await createManualInvoice(acc, {
        projectId: p.project.id,
        lines: [{ description: "دفعة", qty: "1", unitPrice: "1000" }],
      });
      await issueInvoice(acc, { invoiceId, issueDate: today });
      return invoiceId;
    };
    const locked = await make();
    const free = await make();
    await lockPortal(acc, { projectId: p.project.id, invoiceId: locked, reason: "متأخر", postCard: false });
    const rows = (await projectFinance(acc, p.project.id)).invoices;
    expect(rows.find((i) => i.id === locked)?.locksPortal).toBe(true);
    expect(rows.find((i) => i.id === free)?.locksPortal).toBe(false);
  });

  it("keeps a payment with unused money on the list however many newer payments there are", async () => {
    const c = await client();
    const base = { clientId: c.id, amount: "50.00", method: "CASH" as const, recordedById: acc.userId };
    const old = await db.clientPayment.create({
      data: { ...base, receivedAt: new Date("2026-01-01"), clientMutationId: randomUUID() },
    });
    await db.clientPayment.createMany({
      data: Array.from({ length: 201 }, () => ({
        ...base,
        receivedAt: new Date("2026-06-01"),
        clientMutationId: randomUUID(),
      })),
    });
    await db.clientPayment.updateMany({
      where: { clientId: c.id, id: { not: old.id } },
      data: { voidedAt: new Date(), voidReason: "تجربة", voidedById: acc.userId },
    });
    const rows = await listPayments(acc, { clientId: c.id });
    expect(rows.find((r) => r.id === old.id)?.credit).toBe("50.00");
    expect(rows).toHaveLength(201);
  });
});
