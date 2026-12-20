/**
 * Custody rules found by the money audit (docs/plans/phase-7.md Q4: a spend is on one of the engineer's active
 * sites). Each test fails on the code as it was before the fix.
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { setProjectStatus } from "@/modules/projects/service";
import { recordAdvance, recordSpend, reviewSpends } from "../service";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return toProblem(e).body.code;
  }
};

describe("custody rules (real Postgres)", () => {
  let acc: Ctx;
  let manager: Ctx;
  let eng: Ctx;
  let engId: string;

  const site = async (status: "PLANNED" | "ACTIVE" | "ON_HOLD" | "HANDED_OVER" | "CLOSED") => {
    const p = await buildProject(db, { members: [{ userId: engId, role: "SITE_ENGINEER" }] });
    if (status !== "ACTIVE") await db.project.update({ where: { id: p.project.id }, data: { status } });
    eng = { ...eng, projectIds: [...(eng.projectIds ?? []), p.project.id] };
    return p.project.id;
  };
  const spend = (projectId: string, amount = "100.00") =>
    recordSpend(eng, {
      projectId,
      category: "نقل",
      amount,
      noReceiptReason: "توكتوك",
      clientMutationId: randomUUID(),
    });

  beforeAll(async () => {
    acc = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    engId = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
    eng = { userId: engId, role: "SITE_ENGINEER", projectIds: [] };
    const emp = await db.employee.create({
      data: {
        userId: engId,
        code: `EMP-C-${randomUUID().slice(0, 6)}`,
        fullName: "مهندس عهدة",
        hireDate: new Date("2026-01-01"),
      },
    });
    await recordAdvance(acc, { employeeId: emp.id, amount: "5000.00" });
  });

  it("a spend goes on a running site only: not one that has not started, not one that is closed", async () => {
    expect(await code(spend(await site("PLANNED")))).toBe("PROJECT_NOT_ACTIVE");
    expect(await code(spend(await site("CLOSED")))).toBe("PROJECT_CLOSED");
    expect(await code(spend(await site("ACTIVE")))).toBe("OK");
    expect(await code(spend(await site("ON_HOLD")))).toBe("OK");
    // handed over: the last small jobs before the final close are still real costs
    expect(await code(spend(await site("HANDED_OVER")))).toBe("OK");
  });

  it("a project with a spend still waiting for a decision cannot be closed; once decided it closes", async () => {
    const projectId = await site("HANDED_OVER");
    const s = await spend(projectId, "250.00");
    expect(await code(setProjectStatus(manager, { projectId, to: "CLOSED" }))).toBe("PENDING_CUSTODY");
    await reviewSpends(acc, { txIds: [s.txId], decision: "APPROVE" });
    expect(await code(setProjectStatus(manager, { projectId, to: "CLOSED" }))).toBe("OK");
    const cost = await db.projectCostEntry.aggregate({
      where: { projectId, source: "CUSTODY" },
      _sum: { amount: true },
    });
    expect(cost._sum.amount?.toFixed(2)).toBe("250.00");
  });
});
