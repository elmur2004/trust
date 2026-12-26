/** Editing a pending spend, what the engineer is told, and spending on a handed-over site (docs/modules/09). */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { D } from "@/lib/money";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { custodyAccountSheet, myCustody } from "../repo";
import { editSpend, recordAdvance, recordSpend, reviewSpends } from "../service";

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

describe("custody completion (real Postgres)", () => {
  let acc: Ctx;
  let eng: Ctx;
  let empId: string;
  let projectId: string;
  let otherId: string;

  const spend = (extra: Record<string, unknown> = {}) =>
    recordSpend(eng, {
      projectId,
      category: "نقل",
      amount: "100",
      note: "رمل",
      noReceiptReason: "توكتوك",
      clientMutationId: randomUUID(),
      ...extra,
    });
  const edit = (txId: string, extra: Record<string, unknown> = {}) => ({
    txId,
    projectId: otherId,
    category: "أكل وشرب",
    amount: "150",
    note: "مياه",
    noReceiptReason: "كشك",
    clientMutationId: randomUUID(),
    ...extra,
  });

  beforeAll(async () => {
    acc = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    const engId = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
    const a = await buildProject(db, { members: [{ userId: engId, role: "SITE_ENGINEER" }] });
    const b = await buildProject(db, { members: [{ userId: engId, role: "SITE_ENGINEER" }] });
    projectId = a.project.id;
    otherId = b.project.id;
    eng = { userId: engId, role: "SITE_ENGINEER", projectIds: [projectId, otherId] };
    empId = (
      await db.employee.create({
        data: {
          userId: engId,
          code: `EMP-C-${randomUUID().slice(0, 6)}`,
          fullName: "مهندس تعديل",
          hireDate: new Date("2026-01-01"),
        },
      })
    ).id;
  });

  it("a handed-over site is offered for spending", async () => {
    await db.project.update({ where: { id: otherId }, data: { status: "HANDED_OVER" } });
    expect((await myCustody(eng)).projects.map((p) => p.id)).toContain(otherId);
  });

  it("my pending spend is edited with the same checks; sending it twice changes it once", async () => {
    const { txId } = await spend();
    const e = edit(txId);
    expect(await code(editSpend(eng, edit(txId, { noReceiptReason: null })))).toBe("RECEIPT_REQUIRED");
    expect(await code(editSpend(eng, edit(txId, { category: "مش موجود" })))).toBe("CUSTODY_CATEGORY");
    expect(await editSpend(eng, e)).toEqual({ txId, replay: false });
    expect(await editSpend(eng, e)).toEqual({ txId, replay: true });
    const row = (await myCustody(eng)).pending.find((t) => t.id === txId)!;
    expect([row.amount, row.category, row.note, row.project?.id]).toEqual([
      "150.00",
      "أكل وشرب",
      "مياه — بدون فاتورة: كشك",
      otherId,
    ]);
    const stranger: Ctx = { ...eng, userId: (await buildUser(db, { role: "SITE_ENGINEER" })).id };
    expect(await code(editSpend(stranger, edit(txId)))).toBe("NOT_FOUND");
    await reviewSpends(acc, { txIds: [txId], decision: "APPROVE" });
    expect(await code(editSpend(eng, edit(txId)))).toBe("CUSTODY_DECIDED");
    // the queued copy of an edit that already arrived is still a success after the review
    expect(await editSpend(eng, e)).toEqual({ txId, replay: true });
  });

  it("a spend edited after the accountant opened the page is not decided on the old figures", async () => {
    const [first, second] = [(await spend()).txId, (await spend()).txId];
    const sheet = (await custodyAccountSheet(acc, empId)).pending;
    const seen = Object.fromEntries(sheet.map((p) => [p.id, p.seen]));
    await editSpend(eng, edit(first, { amount: "5000" }));
    const before = (await myCustody(eng)).balance;
    const r = await reviewSpends(acc, { txIds: [first, second], seen, decision: "APPROVE" });
    expect(r).toEqual({ reviewed: 1, skipped: 0, changed: [first] });
    expect((await db.custodyTransaction.findUniqueOrThrow({ where: { id: first } })).status).toBe("PENDING");
    expect(await db.projectCostEntry.count({ where: { source: "CUSTODY", sourceId: first } })).toBe(0);
    expect(
      D(before)
        .minus((await myCustody(eng)).balance)
        .toFixed(2),
    ).toBe("100.00");
    // a spend the page never showed is not decided either
    expect((await reviewSpends(acc, { txIds: [first], seen: {}, decision: "APPROVE" })).changed).toEqual([first]);
    const now = (await custodyAccountSheet(acc, empId)).pending.find((p) => p.id === first)!;
    await reviewSpends(acc, { txIds: [first], seen: { [first]: now.seen }, decision: "REJECT", reason: "المبلغ كبير" });
  });

  it("one receipt photo proves one spend, until that spend is rejected or withdrawn", async () => {
    const photo = async () => {
      const clientMutationId = randomUUID();
      await db.mediaAsset.create({
        data: {
          kind: "PHOTO",
          storageKey: `t/${clientMutationId}.jpg`,
          mime: "image/jpeg",
          sizeBytes: 10,
          uploadedById: eng.userId,
          projectId,
          clientMutationId,
        },
      });
      return clientMutationId;
    };
    const photoMutationId = await photo();
    const both = await Promise.all([code(spend({ photoMutationId })), code(spend({ photoMutationId }))]);
    expect(both.sort()).toEqual(["OK", "RECEIPT_USED"]);
    const { txId } = await spend();
    expect(await code(editSpend(eng, edit(txId, { projectId, photoMutationId })))).toBe("RECEIPT_USED");
    const used = await db.custodyTransaction.findFirstOrThrow({
      where: { invoiceAsset: { clientMutationId: photoMutationId } },
    });
    await reviewSpends(acc, { txIds: [used.id], decision: "REJECT", reason: "الصورة مش واضحة" });
    expect(await code(spend({ photoMutationId }))).toBe("OK");
  });

  it("the engineer is told about a rejection (with the reason) and an advance", async () => {
    await db.notification.deleteMany({ where: { userId: eng.userId } });
    await recordAdvance(acc, { employeeId: empId, amount: "500" });
    const { txId } = await spend();
    await reviewSpends(acc, { txIds: [txId], decision: "REJECT", reason: "مفيش فاتورة" });
    const rows = await db.notification.findMany({ where: { userId: eng.userId }, orderBy: { createdAt: "asc" } });
    expect(rows.map((n) => [n.type, n.url])).toEqual([
      ["custody.advance", "/custody"],
      ["custody.rejected", "/custody"],
    ]);
    expect(rows[1]!.body).toContain("مفيش فاتورة");
  });
});
