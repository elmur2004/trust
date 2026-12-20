import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { asDbDate, cairoTimeToUtc } from "@/lib/time";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { recordAdvance } from "@/modules/custody/service";
import { addSalary } from "@/modules/employees/service";
import { DEFAULT_POLICY_RULES } from "../policy";
import { ownPayslip, ownPayslips, payslipDetail, runDetail } from "../repo";
import { decideOvertime, requestOvertime } from "../overtime";
import {
  accountantReview,
  addComment,
  addManualLine,
  computeRun,
  createRun,
  lockDueRuns,
  lockRunNow,
  managerReview,
  markPaid,
  openDispute,
  ownerApprove,
  resolveComment,
  resolveDispute,
  savePolicy,
  sendBack,
  setCustodyDeduction,
} from "../service";

const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return { status: 200, code: "OK" };
  } catch (e) {
    const x = toProblem(e);
    return { status: x.status, code: x.body.code };
  }
};
const pad = (n: number) => String(n).padStart(2, "0");

describe("payroll runs (real Postgres)", () => {
  let acc: Ctx;
  let mgr: Ctx;
  let owner: Ctx;
  let eng: Ctx;
  let other: Ctx;
  let engEmp: string;
  let otherEmp: string;
  let projectId: string;
  let year: number;
  let month: number;
  let runId: string;
  const d = (day: number) => `${year}-${pad(month)}-${pad(day)}`;

  /** A free pair of consecutive past months (runs are unique per month and the test DB is reused). */
  async function freeMonths() {
    for (;;) {
      const y = 2000 + Math.floor(Math.random() * 23);
      const m = 1 + Math.floor(Math.random() * 11);
      const taken = await db.payrollRun.count({
        where: {
          OR: [
            { periodYear: y, periodMonth: m },
            { periodYear: y, periodMonth: m + 1 },
          ],
        },
      });
      if (!taken) return { y, m };
    }
  }

  const exception = async (
    employeeId: string,
    workDate: string,
    kind: "LATE_ARRIVAL" | "ABSENCE",
    confirm: boolean,
  ) => {
    const x = await db.attendanceException.create({
      data: {
        employeeId,
        workDate: asDbDate(workDate),
        kind,
        dedupeKey: `${kind}:${employeeId}:${workDate}:${randomUUID()}`,
      },
    });
    if (confirm) await decide(x.id);
    return x.id;
  };
  const decide = (id: string) =>
    db.attendanceException.update({
      where: { id },
      data: { status: "CONFIRMED", resolutionKind: "CONFIRM", resolvedAt: new Date(), resolvedById: mgr.userId },
    });

  beforeAll(async () => {
    acc = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    mgr = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    owner = { userId: (await buildUser(db, { role: "OWNER" })).id, role: "OWNER" };
    const e1 = await buildUser(db, { role: "SITE_ENGINEER" });
    const e2 = await buildUser(db, { role: "SITE_ENGINEER" });
    const p = await buildProject(db, { members: [{ userId: e1.id, role: "SITE_ENGINEER" }] });
    projectId = p.project.id;
    eng = { userId: e1.id, role: "SITE_ENGINEER", projectIds: [projectId] };
    other = { userId: e2.id, role: "SITE_ENGINEER", projectIds: [] };
    const schedule = await db.workSchedule.create({
      data: { name: `دوام ${randomUUID().slice(0, 4)}`, startTime: "09:00", endTime: "17:00", weekendDays: [5] },
    });
    const mk = async (userId: string, name: string) =>
      (
        await db.employee.create({
          data: {
            userId,
            code: `EMP-P-${randomUUID().slice(0, 8)}`,
            fullName: name,
            hireDate: new Date("1999-01-01"),
            scheduleId: schedule.id,
          },
        })
      ).id;
    engEmp = await mk(e1.id, "مهندس المرتبات");
    otherEmp = await mk(e2.id, "مهندس تاني");
    for (const employeeId of [engEmp, otherEmp])
      await addSalary(acc, { employeeId, baseSalary: "9000.00", allowances: "0", effectiveFrom: "1999-01-01" });
    if (!(await db.policyVersion.count()))
      await savePolicy(owner, { daysPerMonth: 30, rules: DEFAULT_POLICY_RULES, note: "لائحة الاختبار" });
    ({ y: year, m: month } = await freeMonths());
  });

  it("compute: evidence lines; recompute is deterministic; open exceptions block review; changed inputs are stale", async () => {
    await db.attendanceDay.create({
      data: {
        employeeId: engEmp,
        workDate: asDbDate(d(5)),
        status: "LATE",
        lateMinutes: 40,
        firstIn: cairoTimeToUtc(d(5), "09:40"),
        source: "FIELD",
      },
    });
    await exception(engEmp, d(5), "LATE_ARRIVAL", true);
    // the month is picked at random: an absence only counts on a working day, so not on its Friday
    const absent = [6, 8].map(d).find((x) => new Date(`${x}T00:00:00Z`).getUTCDay() !== 5)!;
    const absence = await exception(engEmp, absent, "ABSENCE", false); // still open
    await db.dailyReport.create({
      data: { projectId, authorId: eng.userId, workDate: asDbDate(d(7)), status: "MISSING" },
    });
    expect((await status(createRun(eng, { year, month }))).status).toBe(403);
    runId = (await createRun(acc, { year, month })).runId;
    expect((await status(createRun(acc, { year, month }))).code).toBe("RUN_EXISTS");
    const c1 = await computeRun(acc, { runId });
    const run1 = await db.payrollRun.findUniqueOrThrow({ where: { id: runId } });
    const ps = await db.payslip.findUniqueOrThrow({
      where: { runId_employeeId: { runId, employeeId: engEmp } },
      include: { lines: true },
    });
    const by = (k: string) => ps.lines.filter((l) => l.ruleKind === k);
    expect(by("BASE")[0]?.amount.toFixed(2)).toBe("9000.00");
    expect(by("LATE_TIER")[0]).toMatchObject({ evidenceType: "AttendanceException" });
    expect(by("LATE_TIER")[0]?.amount.toFixed(2)).toBe("150.00");
    expect(by("MISSING_REPORT")[0]?.amount.toFixed(2)).toBe("75.00");
    expect(ps.anomalies).toContain("OPEN_EXCEPTIONS");
    // recompute: same hash, same lines
    const c2 = await computeRun(acc, { runId });
    expect(c2.hash).toBe(c1.hash);
    const ps2 = await db.payslip.findUniqueOrThrow({
      where: { runId_employeeId: { runId, employeeId: engEmp } },
      include: { lines: true },
    });
    const strip = (ls: typeof ps.lines) =>
      ls.map((l) => [l.lineKey, l.amount.toFixed(2), l.qty.toFixed(3), l.rate.toFixed(4)]).sort();
    expect(strip(ps2.lines)).toEqual(strip(ps.lines));
    expect((await db.payrollRun.findUniqueOrThrow({ where: { id: runId } })).computeRevision).toBe(
      run1.computeRevision + 1,
    );
    // an open exception blocks the accountant's review
    expect((await status(accountantReview(acc, { runId }))).code).toBe("PAYROLL_BLOCKED");
    // deciding it changes the inputs: the review refuses the stale computation until a recompute
    await decide(absence);
    expect((await status(accountantReview(acc, { runId }))).code).toBe("STALE_INPUTS");
    await computeRun(acc, { runId });
    const ps3 = await db.payslip.findUniqueOrThrow({
      where: { runId_employeeId: { runId, employeeId: engEmp } },
      include: { lines: true },
    });
    expect(ps3.lines.find((l) => l.ruleKind === "ABSENCE")?.amount.toFixed(2)).toBe("300.00");
    expect(ps3.net.toFixed(2)).toBe("8475.00");
    expect((await accountantReview(acc, { runId })).status).toBe("ACCOUNTANT_REVIEWED");
    expect((await status(managerReview(acc, { runId }))).status).toBe(403);
  });

  it("send back with comments; manual and custody lines; the owner's approval opens the window and freezes the period", async () => {
    await addComment(mgr, { runId, text: "خصم الغياب ده متأكدين منه؟" });
    await sendBack(mgr, { runId, text: "راجع غياب يوم 6" });
    expect((await db.payrollRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe("COMPUTED");
    expect((await status(accountantReview(acc, { runId }))).code).toBe("COMMENTS_OPEN");
    for (const c of await db.payrollComment.findMany({ where: { runId, resolvedAt: null } }))
      await resolveComment(acc, { commentId: c.id });
    // nobody edits their own pay; manual lines need a note and stay across recomputes
    const accEmp = await db.employee.create({
      data: {
        userId: acc.userId,
        code: `EMP-A-${randomUUID().slice(0, 8)}`,
        fullName: "محاسب",
        hireDate: new Date("1999-01-01"),
      },
    });
    await addSalary(owner, { employeeId: accEmp.id, baseSalary: "8000.00", effectiveFrom: "1999-01-01" });
    await computeRun(acc, { runId });
    expect(
      (
        await status(
          addManualLine(acc, {
            runId,
            employeeId: accEmp.id,
            kind: "EARNING",
            label: "مكافأة",
            amount: "100",
            note: "لنفسي",
          }),
        )
      ).status,
    ).toBe(403);
    await addManualLine(acc, {
      runId,
      employeeId: engEmp,
      kind: "EARNING",
      label: "مكافأة شغل زيادة",
      amount: "500",
      note: "موقع الشروق",
    });
    await recordAdvance(acc, { employeeId: engEmp, amount: "1000.00" });
    expect((await status(setCustodyDeduction(acc, { runId, employeeId: engEmp, amount: "5000.00" }))).status).toBe(422);
    await setCustodyDeduction(acc, { runId, employeeId: engEmp, amount: "400.00" });
    await computeRun(acc, { runId });
    const ps = await db.payslip.findUniqueOrThrow({ where: { runId_employeeId: { runId, employeeId: engEmp } } });
    expect(ps.net.toFixed(2)).toBe("8575.00"); // 8475 + 500 − 400
    await accountantReview(acc, { runId });
    await managerReview(mgr, { runId });
    const now = new Date();
    const ap = await ownerApprove(owner, { runId }, now);
    expect(ap.status).toBe("DISPUTE_WINDOW");
    expect(new Date(ap.disputeWindowEndsAt).getTime() - now.getTime()).toBe(48 * 3_600_000);
    // frozen from approval: attendance, salary, recompute and manual lines all refused
    await expect(
      db.attendanceDay.create({
        data: {
          employeeId: engEmp,
          workDate: asDbDate(d(12)),
          status: "PRESENT",
          firstIn: cairoTimeToUtc(d(12), "09:00"),
          source: "FIELD",
        },
      }),
    ).rejects.toThrow(/immutable/);
    expect(
      (await status(addSalary(acc, { employeeId: engEmp, baseSalary: "9500", effectiveFrom: d(15) }))).status,
    ).toBe(423);
    expect((await status(computeRun(acc, { runId }))).status).toBe(423);
    expect(
      (
        await status(
          addManualLine(acc, {
            runId,
            employeeId: engEmp,
            kind: "EARNING",
            label: "مكافأة",
            amount: "1",
            note: "بعد الاعتماد",
          }),
        )
      ).status,
    ).toBe(423);
    // the employee sees the payslip now (not before), without reviewer comments
    const mine = await ownPayslips(eng);
    expect(mine.find((x) => x.year === year && x.month === month)?.net).toBe("8575.00");
    const own = await ownPayslip(eng, ps.id);
    expect(JSON.stringify(own)).not.toMatch(/comment|متأكدين|authorRole/);
    expect((await status(ownPayslip(other, ps.id))).status).toBe(404);
  });

  it("disputes during the window; lock at the window's end posts custody once; carried differences reach the next run", async () => {
    const ps = await payslipDetail(
      acc,
      (await db.payslip.findUniqueOrThrow({ where: { runId_employeeId: { runId, employeeId: engEmp } } })).id,
    );
    const late = ps.lines.find((l) => l.ruleKind === "LATE_TIER")!;
    const report = ps.lines.find((l) => l.ruleKind === "MISSING_REPORT")!;
    expect(
      (await status(openDispute(other, { payslipLineId: late.id, reason: "مش بتاعي", clientMutationId: randomUUID() })))
        .status,
    ).toBe(403);
    const cmid = randomUUID();
    const d1 = await openDispute(eng, { payslipLineId: late.id, reason: "كنت في زيارة عميل", clientMutationId: cmid });
    expect((await openDispute(eng, { payslipLineId: late.id, reason: "تاني", clientMutationId: cmid })).replay).toBe(
      true,
    );
    expect(
      (await status(openDispute(eng, { payslipLineId: late.id, reason: "تاني", clientMutationId: randomUUID() }))).code,
    ).toBe("DISPUTE_OPEN");
    // adjusted during the window: the line, the payslip and the run follow; flagged for the owner
    await resolveDispute(acc, {
      disputeId: d1.disputeId,
      outcome: "ADJUSTED",
      amount: "75.00",
      reply: "اتحسب ربع يوم بس",
    });
    const after = await db.payslip.findUniqueOrThrow({ where: { id: ps.id } });
    expect(after.net.toFixed(2)).toBe("8650.00");
    expect(after.adjustedAfterApproval).toBe(true);
    const d2 = await openDispute(eng, {
      payslipLineId: report.id,
      reason: "التقرير اتبعت",
      clientMutationId: randomUUID(),
    });
    // lock: refused before the end of the window; the job locks it after; custody posted once
    expect((await status(lockRunNow(acc, { runId }))).code).toBe("WINDOW_OPEN");
    const later = new Date(Date.now() + 49 * 3_600_000);
    expect((await lockDueRuns(later)).find((x) => x.runId === runId)?.ok).toBe(true);
    expect((await lockDueRuns(later)).find((x) => x.runId === runId)).toBeUndefined();
    const custody = await db.custodyTransaction.findMany({ where: { payslipLine: { payslip: { runId } } } });
    expect(custody.map((t) => [t.type, t.amount.toFixed(2)])).toEqual([["RETURN", "400.00"]]);
    expect((await db.custodyAccount.findUniqueOrThrow({ where: { employeeId: engEmp } })).balance.toFixed(2)).toBe(
      "600.00",
    );
    // locked: nothing changes, not even by bypassing the services
    expect(
      (
        await status(
          resolveDispute(acc, { disputeId: d2.disputeId, outcome: "ADJUSTED", amount: "0", reply: "x اتأكدنا" }),
        )
      ).code,
    ).toBe("ADJUST_CLOSED");
    await expect(db.payslipLine.update({ where: { id: report.id }, data: { amount: 1 } })).rejects.toThrow(/immutable/);
    // locked: the services refuse too (Acceptance: "a locked run rejects any write at the service layer")
    expect((await status(computeRun(acc, { runId }))).status).toBe(423);
    expect(
      (
        await status(
          addManualLine(acc, {
            runId,
            employeeId: engEmp,
            kind: "EARNING",
            label: "مكافأة",
            amount: "1",
            note: "بعد القفل",
          }),
        )
      ).status,
    ).toBe(423);
    expect((await status(setCustodyDeduction(acc, { runId, employeeId: engEmp, amount: "1.00" }))).status).toBe(423);
    await expect(db.payrollRun.update({ where: { id: runId }, data: { totalNet: 1 } })).rejects.toThrow(/immutable/);
    // carried: the 75 refund goes to the next run and is consumed when that run locks
    await resolveDispute(acc, {
      disputeId: d2.disputeId,
      outcome: "CARRIED",
      amount: "0",
      reply: "التقرير وصل؛ هيترد الشهر الجاي",
    });
    const adj = await db.payrollAdjustment.findFirstOrThrow({ where: { sourceDisputeId: d2.disputeId } });
    expect(adj.amount.toFixed(2)).toBe("75.00");
    await markPaid(acc, { runId });
    expect((await runDetail(acc, runId)).run.status).toBe("PAID");
    const next = (await createRun(acc, { year, month: month + 1 })).runId;
    await computeRun(acc, { runId: next });
    const nps = await db.payslip.findUniqueOrThrow({
      where: { runId_employeeId: { runId: next, employeeId: engEmp } },
      include: { lines: true },
    });
    expect(nps.lines.find((l) => l.ruleKind === "ADJUSTMENT")).toMatchObject({ kind: "EARNING", evidenceId: adj.id });
  });

  it("overtime: recorded by HR, decided by someone else, paid only when approved", async () => {
    const y = year;
    const m = month + 1;
    const day = `${y}-${pad(m)}-10`;
    const next = await db.payrollRun.findFirstOrThrow({ where: { periodYear: y, periodMonth: m } });
    // someone with the app needs a real check-out that day: 19:30 against a 17:00 end = 150 measured minutes
    expect(
      (await status(requestOvertime(mgr, { employeeId: otherEmp, workDate: day, minutes: 120, reason: "صب سقف" })))
        .status,
    ).toBe(422);
    await db.attendanceDay.create({
      data: {
        employeeId: otherEmp,
        workDate: asDbDate(day),
        status: "PRESENT",
        firstIn: cairoTimeToUtc(day, "09:00"),
        lastOut: cairoTimeToUtc(day, "19:30"),
        source: "FIELD",
      },
    });
    expect(
      (await status(requestOvertime(mgr, { employeeId: otherEmp, workDate: day, minutes: 200, reason: "كتير" })))
        .status,
    ).toBe(422);
    const r = await requestOvertime(mgr, { employeeId: otherEmp, workDate: day, minutes: 120, reason: "صب سقف" });
    expect((await status(decideOvertime(mgr, { requestId: r.requestId, decision: "APPROVED" }))).status).toBe(403); // four eyes
    expect(
      (await status(requestOvertime(acc, { employeeId: otherEmp, workDate: day, minutes: 60, reason: "تاني" }))).code,
    ).toBe("OVERTIME_EXISTS");
    await decideOvertime(owner, { requestId: r.requestId, decision: "APPROVED" });
    await computeRun(acc, { runId: next.id });
    const ps = await db.payslip.findUniqueOrThrow({
      where: { runId_employeeId: { runId: next.id, employeeId: otherEmp } },
      include: { lines: true },
    });
    expect(ps.lines.find((l) => l.ruleKind === "OVERTIME")?.amount.toFixed(2)).toBe("112.50"); // 2 h × 56.25
  });

  it("the next run pays the carried difference once and consumes it when it locks; custody is capped by the balance", async () => {
    const next = await db.payrollRun.findFirstOrThrow({ where: { periodYear: year, periodMonth: month + 1 } });
    // custody: deduct 500 while 600 is held, then the engineer hands back 300 before the lock → 300 posted, 200 owed back
    await setCustodyDeduction(acc, { runId: next.id, employeeId: engEmp, amount: "500.00" });
    await computeRun(acc, { runId: next.id });
    await accountantReview(acc, { runId: next.id });
    await managerReview(mgr, { runId: next.id });
    await ownerApprove(owner, { runId: next.id });
    const { recordReturn } = await import("@/modules/custody/service");
    await recordReturn(acc, { employeeId: engEmp, amount: "300.00" });
    const later = new Date(Date.now() + 49 * 3_600_000);
    expect((await lockDueRuns(later)).find((x) => x.runId === next.id)?.ok).toBe(true);
    const adj = await db.payrollAdjustment.findMany({ where: { employeeId: engEmp } });
    expect(adj.find((a) => a.sourceRunId === runId)?.consumedRunId).toBe(next.id);
    const short = adj.find((a) => a.sourceRunId === next.id);
    expect(short?.amount.toFixed(2)).toBe("200.00");
    expect((await db.custodyAccount.findUniqueOrThrow({ where: { employeeId: engEmp } })).balance.toFixed(2)).toBe(
      "0.00",
    );
  });

  it("a month that has not ended cannot be approved: its last days would freeze before anyone is marked on them", async () => {
    const today = new Date();
    const y = today.getUTCFullYear();
    const m = today.getUTCMonth() + 1;
    const open = (await createRun(acc, { year: y, month: m })).runId;
    await computeRun(acc, { runId: open });
    await accountantReview(acc, { runId: open });
    await managerReview(mgr, { runId: open });
    expect((await status(ownerApprove(owner, { runId: open }))).code).toBe("PAYROLL_PERIOD_OPEN");
    expect((await db.payrollRun.findUniqueOrThrow({ where: { id: open } })).status).toBe("MANAGER_REVIEWED");
    // the day after the period ends it goes through
    const after = new Date(Date.UTC(y, m, 1, 12));
    expect((await ownerApprove(owner, { runId: open }, after)).status).toBe("DISPUTE_WINDOW");
  });
});
