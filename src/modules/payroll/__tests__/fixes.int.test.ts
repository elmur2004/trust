/** Third review: a custody deduction paid back twice, and overtime paid beyond what a corrected day measures. */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { asDbDate, cairoTimeToUtc } from "@/lib/time";
import { buildUser } from "@/test/fixtures/users";
import { saveManualDay } from "@/modules/attendance/office";
import { recordAdvance, recordReturn } from "@/modules/custody/service";
import { addSalary } from "@/modules/employees/service";
import { decideOvertime, requestOvertime } from "../overtime";
import { DEFAULT_POLICY_RULES } from "../policy";
import { evidenceDetail } from "../repo";
import {
  accountantReview,
  computeRun,
  createRun,
  lockDueRuns,
  managerReview,
  openDispute,
  ownerApprove,
  resolveDispute,
  savePolicy,
  setCustodyDeduction,
} from "../service";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    const x = toProblem(e);
    const d = x.body.details as { message?: string }[] | undefined;
    return d?.[0]?.message ?? x.body.code;
  }
};

let acc: Ctx;
let mgr: Ctx;
let owner: Ctx;
let scheduleId: string;

async function engineer() {
  const u = await buildUser(db, { role: "SITE_ENGINEER" });
  const e = await db.employee.create({
    data: {
      userId: u.id,
      code: `EMP-F-${randomUUID().slice(0, 8)}`,
      fullName: "مهندس المراجعة",
      hireDate: new Date("2020-01-01"),
      scheduleId,
    },
  });
  await addSalary(acc, { employeeId: e.id, baseSalary: "9000.00", effectiveFrom: "2020-01-01" });
  const ctx: Ctx = { userId: u.id, role: "SITE_ENGINEER", projectIds: [] };
  return { ctx, employeeId: e.id };
}

beforeAll(async () => {
  acc = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
  mgr = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
  owner = { userId: (await buildUser(db, { role: "OWNER" })).id, role: "OWNER" };
  scheduleId = (
    await db.workSchedule.create({
      data: { name: "دوام المراجعة", startTime: "09:00", endTime: "17:00", weekendDays: [5] },
    })
  ).id;
  await savePolicy(owner, { daysPerMonth: 30, rules: DEFAULT_POLICY_RULES });
});

const later = () => new Date(Date.now() + 49 * 3_600_000);
/** 500 deducted from an approved run; `cash` handed back before it locks. */
async function deductedCustody(year: number, month: number, advance = "500.00", cash: string | null = "200.00") {
  const e = await engineer();
  await recordAdvance(acc, { employeeId: e.employeeId, amount: advance });
  const { runId } = await createRun(acc, { year, month });
  await computeRun(acc, { runId });
  await setCustodyDeduction(acc, { runId, employeeId: e.employeeId, amount: "500.00" });
  await computeRun(acc, { runId });
  await accountantReview(acc, { runId });
  await managerReview(mgr, { runId });
  await ownerApprove(owner, { runId });
  if (cash) await recordReturn(acc, { employeeId: e.employeeId, amount: cash });
  const line = await db.payslipLine.findFirstOrThrow({
    where: { ruleKind: "CUSTODY", payslip: { runId, employeeId: e.employeeId } },
  });
  const { disputeId } = await openDispute(e.ctx, {
    payslipLineId: line.id,
    reason: "رجعت منهم ٢٠٠ كاش",
    clientMutationId: randomUUID(),
  });
  const carry = (amount = "300.00") =>
    resolveDispute(acc, { disputeId, outcome: "CARRIED", amount, reply: "هيترد الشهر الجاي" });
  return { ...e, runId, line, carry };
}

const settled = async (employeeId: string, lineId: string) => {
  const adjustments = await db.payrollAdjustment.findMany({ where: { employeeId } });
  const posted = await db.custodyTransaction.findUniqueOrThrow({ where: { payslipLineId: lineId } });
  const account = await db.custodyAccount.findUniqueOrThrow({ where: { employeeId } });
  return {
    owed: adjustments.reduce((s, a) => s + Number(a.amount), 0).toFixed(2),
    posted: posted.amount.toFixed(2),
    balance: account.balance.toFixed(2),
  };
};

describe("a custody deduction is paid back only once", () => {
  it("carried before the lock: the lock owes nothing more", async () => {
    const d = await deductedCustody(2025, 1);
    await d.carry();
    expect((await lockDueRuns(later())).find((x) => x.runId === d.runId)?.ok).toBe(true);
    // deducted 500, 300 posted to custody, 200 owed back to the employee
    expect(await settled(d.employeeId, d.line.id)).toEqual({ owed: "200.00", posted: "300.00", balance: "0.00" });
  });

  it("carried after the lock: the difference the lock already owed is not owed again", async () => {
    const d = await deductedCustody(2025, 2);
    expect((await lockDueRuns(later())).find((x) => x.runId === d.runId)?.ok).toBe(true);
    await d.carry();
    expect(await settled(d.employeeId, d.line.id)).toEqual({ owed: "200.00", posted: "300.00", balance: "0.00" });
    expect((await db.payrollDispute.findFirstOrThrow({ where: { payslipLineId: d.line.id } })).outcome).toBe("CARRIED");
  });
});

describe("a disputed custody deduction leaves the rest held as custody", () => {
  it("whether it is carried before or after the lock", async () => {
    for (const [month, before] of [
      [3, true],
      [4, false],
    ] as const) {
      const d = await deductedCustody(2024, month, "1000.00", null);
      if (before) {
        expect(await code(d.carry("600.00"))).toBe("CUSTODY_MORE");
        await d.carry();
      }
      expect((await lockDueRuns(later())).find((x) => x.runId === d.runId)?.ok).toBe(true);
      if (!before) await d.carry();
      // 500 deducted, 300 was right: 200 paid back with the salary, 700 still held
      expect(await settled(d.employeeId, d.line.id), before ? "before" : "after").toEqual({
        owed: "200.00",
        posted: before ? "300.00" : "500.00",
        balance: "700.00",
      });
    }
  });
});

describe("approved overtime never exceeds what the day measures", () => {
  /** Checked out at 19:00: 120 minutes after the schedule end. */
  async function lateDay(day: string) {
    const e = await engineer();
    await db.attendanceDay.create({
      data: {
        employeeId: e.employeeId,
        workDate: asDbDate(day),
        status: "PRESENT",
        firstIn: cairoTimeToUtc(day, "09:00"),
        lastOut: cairoTimeToUtc(day, "19:00"),
        source: "FIELD",
      },
    });
    const ask = () => requestOvertime(mgr, { employeeId: e.employeeId, workDate: day, minutes: 120, reason: "صب سقف" });
    const leftAt = (outTime: string) =>
      saveManualDay(mgr, {
        employeeId: e.employeeId,
        workDate: day,
        inTime: "09:00",
        outTime,
        reason: "تصحيح الانصراف",
      });
    return { ...e, ask, leftAt };
  }

  it("compute pays the measured minutes, shows both numbers and flags the payslip; more time adds nothing", async () => {
    const e = await lateDay("2025-03-04");
    const { requestId } = await e.ask();
    await decideOvertime(owner, { requestId, decision: "APPROVED" });
    const { runId } = await createRun(acc, { year: 2025, month: 3 });
    const read = async () => {
      await computeRun(acc, { runId });
      const p = await db.payslip.findUniqueOrThrow({
        where: { runId_employeeId: { runId, employeeId: e.employeeId } },
        include: { lines: true },
      });
      const l = p.lines.find((x) => x.ruleKind === "OVERTIME")!;
      return { label: l.label, amount: l.amount.toFixed(2), flagged: p.anomalies.includes("OVERTIME_OVER_MEASURED") };
    };
    expect(await read()).toMatchObject({ amount: "112.50", flagged: false });
    await e.leftAt("18:00");
    const half = await read();
    expect(half).toMatchObject({ amount: "56.25", flagged: true });
    expect(half.label).toContain("60");
    expect(half.label).toContain("120");
    expect(await evidenceDetail(acc, "OvertimeRequest", requestId)).toMatchObject({ minutes: 120, measured: 60 });
    await e.leftAt("17:00");
    expect(await read()).toMatchObject({ amount: "0.00", flagged: true });
    await e.leftAt("21:00");
    expect(await read()).toMatchObject({ amount: "112.50", flagged: false });
  });

  it("approving after the day was corrected is refused over the measured time; rejecting still works", async () => {
    const e = await lateDay("2025-04-08");
    const { requestId } = await e.ask();
    await e.leftAt("18:00");
    expect(await code(decideOvertime(owner, { requestId, decision: "APPROVED" }))).toBe("OVERTIME_OVER_MEASURED");
    // a correction with no departure leaves nothing to verify, as when the request is recorded
    await saveManualDay(mgr, { employeeId: e.employeeId, workDate: "2025-04-08", inTime: "09:00", reason: "مش معروف" });
    expect(await code(decideOvertime(owner, { requestId, decision: "APPROVED" }))).toBe("OVERTIME_NO_CHECKOUT");
    expect(await code(decideOvertime(owner, { requestId, decision: "REJECTED", note: "مشي بدري" }))).toBe("OK");
  });
});
