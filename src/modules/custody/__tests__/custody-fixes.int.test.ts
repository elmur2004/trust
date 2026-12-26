/**
 * Third review: a spend keeps its own site when corrected (even one the engineer left), and a pending spend is never
 * pushed out of the lists by newer history (docs/modules/09).
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { custodyAccountSheet, myCustody } from "../repo";
import { cancelSpend, editSpend, recordAdvance, recordSpend } from "../service";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return toProblem(e).body.code;
  }
};

describe("custody fixes (real Postgres)", () => {
  let acc: Ctx;
  let engId: string;
  let empId: string;

  const site = async (member = true) => {
    const p = await buildProject(db, { members: member ? [{ userId: engId, role: "SITE_ENGINEER" }] : [] });
    return p.project.id;
  };
  const eng = (...projectIds: string[]): Ctx => ({ userId: engId, role: "SITE_ENGINEER", projectIds });
  const body = (projectId: string, amount = "100.00") => ({
    projectId,
    category: "نقل",
    amount,
    noReceiptReason: "توكتوك",
    clientMutationId: randomUUID(),
  });

  beforeAll(async () => {
    acc = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    engId = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
    empId = (
      await db.employee.create({
        data: {
          userId: engId,
          code: `EMP-F-${randomUUID().slice(0, 6)}`,
          fullName: "مهندس",
          hireDate: new Date("2026-01-01"),
        },
      })
    ).id;
    await recordAdvance(acc, { employeeId: empId, amount: "5000.00" });
  });

  it("keeps the site of one's own pending spend after leaving it; moving it needs membership", async () => {
    const a = await site();
    const b = await site();
    const c = await site(false);
    const { txId } = await recordSpend(eng(a, b), body(a));
    await db.projectMember.deleteMany({ where: { projectId: a, userId: engId } });
    const now = eng(b); // off site A, still on B

    expect(await code(editSpend(now, { ...body(a, "150.00"), txId }))).toBe("OK");
    expect((await db.custodyTransaction.findUniqueOrThrow({ where: { id: txId } })).projectId).toBe(a);
    expect(await code(editSpend(now, { ...body(c), txId }))).toBe("FORBIDDEN");
    expect(await code(editSpend(now, { ...body(b), txId }))).toBe("OK");
    // and back to a site they left is a move like any other
    expect(await code(editSpend(now, { ...body(a), txId }))).toBe("FORBIDDEN");

    const left = await recordSpend(eng(b), body(b));
    expect(await code(cancelSpend(eng(), { txId: left.txId }))).toBe("OK");
    // somebody else's spend is still not theirs
    const other = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
    expect(await code(editSpend({ userId: other, role: "SITE_ENGINEER", projectIds: [b] }, { ...body(b), txId }))).toBe(
      "NOT_FOUND",
    );
  });

  it("lists every pending spend however much newer history there is", async () => {
    const a = await site();
    const { txId } = await recordSpend(eng(a), { ...body(a), occurredAt: "2026-01-05T10:00:00+02:00" });
    const account = await db.custodyAccount.findUniqueOrThrow({ where: { employeeId: empId } });
    for (let i = 0; i < 201; i++) await recordAdvance(acc, { employeeId: empId, amount: "1.00" });
    expect(await db.custodyTransaction.count({ where: { accountId: account.id } })).toBeGreaterThan(200);

    const phone = await myCustody(eng(a));
    expect(phone.pending.map((t) => t.id)).toContain(txId);
    expect(phone.history.length).toBe(40);
    const sheet = await custodyAccountSheet(acc, empId);
    expect(sheet.pending.map((t) => t.id)).toContain(txId);
    expect(sheet.history.length).toBe(200);
  });
});
