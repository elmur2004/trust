/** Phase 8 completion: corrections by hand, evidence, overtime taken back, run deletion, outputs, own payslips. */
import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { asDbDate, cairoTimeToUtc } from "@/lib/time";
import { buildUser } from "@/test/fixtures/users";
import { cancelManualDay, saveManualDay } from "@/modules/attendance/office";
import { addSalary } from "@/modules/employees/service";
import { exportRun } from "../export";
import { cancelOvertime, decideOvertime, requestOvertime } from "../overtime";
import { DEFAULT_POLICY_RULES } from "../policy";
import { evidenceDetail, overtimeQueue, ownPayslip, ownPayslips, payslipDetail, runDetail } from "../repo";
import {
  accountantReview,
  addComment,
  addManualLine,
  computeRun,
  createRun,
  deleteRun,
  lockRunNow,
  managerReview,
  markPaid,
  openDispute,
  ownerApprove,
  payrollReminders,
  resolveDispute,
  savePolicy,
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

let acc: Ctx;
let mgr: Ctx;
let owner: Ctx;
let eng: Ctx;
let engEmp: string;
let officeEmp: string;

const slip = async (runId: string, employeeId = engEmp) =>
  db.payslip.findUniqueOrThrow({
    where: { runId_employeeId: { runId, employeeId } },
    include: { lines: true },
  });
/** Check-in, then a departure the system had to close (a forgotten check-out). */
const forgotten = async (day: string) => {
  const session = await db.attendanceSession.create({
    data: {
      userId: eng.userId,
      projectId: (await db.project.findFirstOrThrow()).id,
      workDate: asDbDate(day),
      checkInAt: cairoTimeToUtc(day, "09:00"),
      checkInLat: "30.1",
      checkInLng: "31.6",
      checkInAccuracy: "10",
      checkInDistance: "5",
    },
  });
  await db.attendanceSession.update({
    where: { id: session.id },
    data: { checkOutAt: cairoTimeToUtc(day, "17:00"), autoClosed: true },
  });
  await db.attendanceDay.create({
    data: {
      employeeId: engEmp,
      workDate: asDbDate(day),
      status: "PRESENT",
      firstIn: cairoTimeToUtc(day, "09:00"),
      lastOut: cairoTimeToUtc(day, "17:00"),
      source: "FIELD",
    },
  });
};
const approve = async (runId: string) => {
  await accountantReview(acc, { runId });
  await managerReview(mgr, { runId });
  await ownerApprove(owner, { runId });
};
const sheet = async (runId: string, kind: "summary" | "cash") => {
  const x = await exportRun(acc, runId, kind);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(x.buf as unknown as ArrayBuffer);
  const rows: string[][] = [];
  wb.worksheets[0]!.eachRow((r) => rows.push((r.values as unknown[]).slice(1).map((v) => String(v ?? ""))));
  return rows;
};

beforeAll(async () => {
  const { buildProject } = await import("@/test/fixtures/users");
  acc = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
  mgr = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
  owner = { userId: (await buildUser(db, { role: "OWNER" })).id, role: "OWNER" };
  const e = await buildUser(db, { role: "SITE_ENGINEER" });
  const p = await buildProject(db, { members: [{ userId: e.id, role: "SITE_ENGINEER" }] });
  eng = { userId: e.id, role: "SITE_ENGINEER", projectIds: [p.project.id] };
  const schedule = await db.workSchedule.create({
    data: { name: "دوام الاختبار", startTime: "09:00", endTime: "17:00", weekendDays: [5] },
  });
  const mk = async (userId: string | null, name: string, extra: object = {}) =>
    (
      await db.employee.create({
        data: {
          userId,
          code: `EMP-C-${randomUUID().slice(0, 8)}`,
          fullName: name,
          hireDate: new Date("2020-01-01"),
          scheduleId: schedule.id,
          ...extra,
        },
      })
    ).id;
  engEmp = await mk(e.id, "مهندس التكملة");
  officeEmp = await mk(null, "موظف المكتب", { paymentMethod: "INSTAPAY", bankAccountNo: "omar@instapay" });
  for (const employeeId of [engEmp, officeEmp])
    await addSalary(acc, { employeeId, baseSalary: "9000.00", effectiveFrom: "2020-01-01" });
  await savePolicy(owner, { daysPerMonth: 30, rules: DEFAULT_POLICY_RULES });
});

describe("days corrected by hand", () => {
  it("a recorded departure is the known one; a correction without one, or a cancelled one, is not", async () => {
    const day = "2025-03-04";
    await forgotten(day);
    const ask = (minutes: number) =>
      requestOvertime(mgr, { employeeId: engEmp, workDate: day, minutes, reason: "صب سقف" });
    expect((await status(ask(60))).code).toBe("VALIDATION");
    const noOut = await saveManualDay(mgr, { employeeId: engEmp, workDate: day, inTime: "09:00", reason: "نسي" });
    expect((await status(ask(60))).code).toBe("VALIDATION");
    await cancelManualDay(mgr, { manualId: noOut.manualId, reason: "غلط" });
    const fixed = await saveManualDay(mgr, {
      employeeId: engEmp,
      workDate: day,
      inTime: "09:00",
      outTime: "19:00",
      reason: "نسي يعمل تشيك أوت",
    });
    // measured from the corrected time: 120 minutes, not more
    expect((await status(ask(121))).code).toBe("VALIDATION");
    expect((await ask(120)).replay).toBe(false);
    // payroll's own measure (automatic overtime) follows the corrected departure and goes back when it is cancelled
    await savePolicy(owner, {
      daysPerMonth: 30,
      rules: DEFAULT_POLICY_RULES.map((r) => (r.kind === "OVERTIME" ? { ...r, requiresApproval: false } : r)),
    });
    const { runId } = await createRun(acc, { year: 2025, month: 3 });
    await computeRun(acc, { runId });
    const ot = async () => (await slip(runId)).lines.find((l) => l.ruleKind === "OVERTIME");
    expect((await ot())?.label).toContain("120");
    await cancelManualDay(mgr, { manualId: fixed.manualId, reason: "طلع مش صح" });
    await computeRun(acc, { runId });
    expect(await ot()).toBeUndefined();
    await savePolicy(owner, { daysPerMonth: 30, rules: DEFAULT_POLICY_RULES });
  });

  it("a confirmed absence on a day corrected afterwards is not deducted and the payslip says why, with the day", async () => {
    const day = "2025-04-07";
    const x = await db.attendanceException.create({
      data: { employeeId: engEmp, workDate: asDbDate(day), kind: "ABSENCE", dedupeKey: `ABSENCE:${engEmp}:${day}` },
    });
    await db.attendanceException.update({
      where: { id: x.id },
      data: { status: "CONFIRMED", resolutionKind: "CONFIRM", resolvedAt: new Date(), resolvedById: mgr.userId },
    });
    await saveManualDay(mgr, {
      employeeId: engEmp,
      workDate: day,
      inTime: "09:00",
      outTime: "17:00",
      reason: "كان في الموقع",
    });
    const { runId } = await createRun(acc, { year: 2025, month: 4 });
    await computeRun(acc, { runId });
    const ps = await slip(runId);
    expect(ps.lines.some((l) => l.ruleKind === "ABSENCE")).toBe(false);
    const d = await payslipDetail(acc, ps.id);
    expect(d.notDeducted).toEqual([{ exceptionId: x.id, workDate: day, reason: "PRESENT" }]);
    // the record behind the line opens: the day itself, for staff who review payroll only
    expect(await evidenceDetail(acc, "AttendanceException", x.id)).toMatchObject({ type: "day", workDate: day });
    expect((await status(evidenceDetail(eng, "AttendanceException", x.id))).status).toBe(403);
    await approve(runId);
    expect((await ownPayslip(eng, ps.id)).notDeducted).toEqual([{ workDate: day, reason: "PRESENT" }]);
  });
});

describe("overtime taken back", () => {
  const day = "2025-05-06";
  const worked = async () =>
    db.attendanceDay.create({
      data: {
        employeeId: engEmp,
        workDate: asDbDate(day),
        status: "PRESENT",
        firstIn: cairoTimeToUtc(day, "09:00"),
        lastOut: cairoTimeToUtc(day, "21:00"),
        source: "FIELD",
      },
    });
  it("the recorder cancels a pending request; an approver takes an approved one back with a reason", async () => {
    await worked();
    const ask = (minutes: number) =>
      requestOvertime(mgr, { employeeId: engEmp, workDate: day, minutes, reason: "صب سقف" });
    const first = await ask(240);
    // only the recorder cancels a pending one
    expect((await status(cancelOvertime(acc, { requestId: first.requestId }))).status).toBe(403);
    expect((await cancelOvertime(mgr, { requestId: first.requestId })).status).toBe("CANCELLED");
    const second = await ask(240);
    await decideOvertime(owner, { requestId: second.requestId, decision: "APPROVED" });
    expect((await status(cancelOvertime(acc, { requestId: second.requestId, reason: "الرقم غلط" }))).status).toBe(403);
    expect((await status(cancelOvertime(owner, { requestId: second.requestId }))).status).toBe(422);
    await cancelOvertime(owner, { requestId: second.requestId, reason: "الرقم غلط" });
    const row = await db.overtimeRequest.findUniqueOrThrow({ where: { id: second.requestId } });
    expect(row).toMatchObject({ status: "CANCELLED", cancelledById: owner.userId, cancelReason: "الرقم غلط" });
    expect(row.decidedById).toBe(owner.userId);
    const third = await ask(40);
    await decideOvertime(owner, { requestId: third.requestId, decision: "APPROVED" });
    expect((await status(cancelOvertime(owner, { requestId: second.requestId, reason: "تاني" }))).code).toBe(
      "OVERTIME_DECIDED",
    );
    const { runId } = await createRun(acc, { year: 2025, month: 5 });
    await computeRun(acc, { runId });
    const lines = (await slip(runId)).lines.filter((l) => l.ruleKind === "OVERTIME");
    expect(lines.map((l) => l.evidenceId)).toEqual([third.requestId]);
    await approve(runId);
    // frozen: no button, and the server refuses
    expect((await overtimeQueue(acc)).find((r) => r.id === third.requestId)?.frozen).toBe(true);
    expect((await status(cancelOvertime(owner, { requestId: third.requestId, reason: "متأخر" }))).status).toBe(423);
  });
});

describe("a schedule changed after overtime was recorded (owner, 2026-12-27)", () => {
  it("is approved and paid on the schedule it was recorded under", async () => {
    const day = "2024-02-06";
    const short = await db.workSchedule.create({
      data: { name: "دوام قصير", startTime: "09:00", endTime: "15:00", weekendDays: [5] }, // 6 hours
    });
    const before = (await db.employee.findUniqueOrThrow({ where: { id: engEmp } })).scheduleId;
    await db.employee.update({ where: { id: engEmp }, data: { scheduleId: short.id } });
    await db.attendanceDay.create({
      data: {
        employeeId: engEmp,
        workDate: asDbDate(day),
        status: "PRESENT",
        firstIn: cairoTimeToUtc(day, "09:00"),
        lastOut: cairoTimeToUtc(day, "17:00"),
        source: "FIELD",
      },
    });
    const { requestId } = await requestOvertime(mgr, {
      employeeId: engEmp,
      workDate: day,
      minutes: 120,
      reason: "صب سقف",
    });
    // the same schedule now ends later, then the employee moves to another one: neither touches that day
    await db.workSchedule.update({ where: { id: short.id }, data: { endTime: "17:00" } });
    await decideOvertime(owner, { requestId, decision: "APPROVED" });
    const { runId } = await createRun(acc, { year: 2024, month: 2 });
    const line = async () => {
      await computeRun(acc, { runId });
      return (await slip(runId)).lines.find((l) => l.ruleKind === "OVERTIME")!;
    };
    const paid = await line();
    expect(paid.qty!.toFixed(3)).toBe("2.000");
    expect(paid.amount.toFixed(2)).toBe("150.00"); // 9000 / 30 / 6 h × 1.5 × 2
    await db.employee.update({ where: { id: engEmp }, data: { scheduleId: before } });
    expect((await line()).amount.toFixed(2)).toBe("150.00");
    expect(await evidenceDetail(acc, "OvertimeRequest", requestId)).toMatchObject({ measured: 120 });
    await deleteRun(acc, { runId });
  });
});

describe("a run made by mistake", () => {
  it("is deleted while never approved, and no reminders follow", async () => {
    const { runId } = await createRun(acc, { year: 2025, month: 6 });
    await computeRun(acc, { runId });
    await addManualLine(acc, {
      runId,
      employeeId: engEmp,
      kind: "EARNING",
      label: "مكافأة",
      amount: "10",
      note: "تجربة",
    });
    expect((await status(deleteRun(eng, { runId }))).status).toBe(403);
    await deleteRun(acc, { runId });
    expect(await db.payrollRun.count({ where: { id: runId } })).toBe(0);
    const before = await db.notification.count({ where: { url: `/payroll/${runId}`, type: "payroll.reminder" } });
    await payrollReminders();
    expect(await db.notification.count({ where: { url: `/payroll/${runId}`, type: "payroll.reminder" } })).toBe(before);
    // the month can be opened again
    const again = await createRun(acc, { year: 2025, month: 6 });
    await computeRun(acc, again);
    // a review comment ("wrong month") doesn't keep a mistaken run alive; its text stays in the audit log
    await addComment(acc, { runId: again.runId, text: "الشهر ده غلط" });
    await deleteRun(acc, { runId: again.runId });
    expect(await db.payrollComment.count({ where: { runId: again.runId } })).toBe(0);
    expect(
      (await db.auditLog.findFirstOrThrow({ where: { action: "payroll.delete", entityId: again.runId } })).before,
    ).toMatchObject({ comments: [{ authorId: acc.userId, text: "الشهر ده غلط" }] });
  });
  it("is not deleted by someone it holds an open comment about", async () => {
    const own = await db.employee.create({
      data: {
        userId: acc.userId,
        code: `EMP-C-${randomUUID().slice(0, 8)}`,
        fullName: "المحاسب",
        hireDate: new Date("2025-06-01"),
        endDate: new Date("2025-06-30"), // in this month's run only
      },
    });
    await addSalary(owner, { employeeId: own.id, baseSalary: "9000.00", effectiveFrom: "2025-06-01" });
    const { runId } = await createRun(acc, { year: 2025, month: 6 });
    await computeRun(acc, { runId });
    const mine = await db.payslip.findUniqueOrThrow({
      where: { runId_employeeId: { runId, employeeId: own.id } },
    });
    await addComment(mgr, { runId, payslipId: mine.id, text: "راجع مرتبك" });
    expect((await status(deleteRun(acc, { runId }))).status).toBe(403);
    expect(await db.payrollComment.count({ where: { runId } })).toBe(1);
    await deleteRun(owner, { runId });
    await db.employee.update({ where: { id: own.id }, data: { userId: null } }); // another test gives them a file
  });
  it("an approved run is never deleted, nor its comments", async () => {
    const run = await db.payrollRun.findFirstOrThrow({ where: { periodYear: 2025, periodMonth: 5 } });
    expect((await status(deleteRun(acc, { runId: run.id }))).status).toBe(423);
  });
});

describe("outputs and own payslips", () => {
  it("summary sheet, account numbers, payout dates, one address for payslip notifications", async () => {
    const { runId } = await createRun(acc, { year: 2025, month: 7 });
    await computeRun(acc, { runId });
    await addManualLine(acc, {
      runId,
      employeeId: officeEmp,
      kind: "DEDUCTION",
      label: "سلفة",
      amount: "100",
      note: "رد سلفة",
    });
    await approve(runId);
    const ps = await slip(runId);
    const rows = await sheet(runId, "summary");
    const head = rows[0]!;
    for (const h of ["الأساسي", "سطور يدوية (خصم)", "الاستحقاقات", "الخصومات", "الصافي", "طريقة القبض", "رقم الحساب"])
      expect(head).toContain(h);
    expect(rows).toHaveLength(1 + 2 + 1);
    const office = rows.find((r) => r.includes("موظف المكتب"))!;
    expect(office[head.indexOf("سطور يدوية (خصم)")]).toBe("100");
    expect(office[head.indexOf("الصافي")]).toBe("8900");
    expect(office[head.indexOf("رقم الحساب")]).toBe("omar@instapay");
    expect(rows.at(-1)![head.indexOf("الصافي")]).toBe("17900");
    expect((await sheet(runId, "cash")).some((r) => r.includes("omar@instapay"))).toBe(true);
    const urls = async (type: string) =>
      (await db.notification.findMany({ where: { userId: eng.userId, type }, select: { url: true } })).map(
        (n) => n.url,
      );
    expect(await urls("payroll.payslip")).toContain(`/hr/my-payslip/${ps.id}`);
    expect((await ownPayslip(eng, ps.id)).payoutDate).toBe("2025-08-02");
    const line = ps.lines.find((l) => l.ruleKind === "BASE")!;
    const d = await openDispute(eng, { payslipLineId: line.id, reason: "الأساسي غلط", clientMutationId: randomUUID() });
    await resolveDispute(acc, { disputeId: d.disputeId, outcome: "REJECTED", reply: "الرقم صح" });
    expect(await urls("payroll.disputeResolved")).toContain(`/hr/my-payslip/${ps.id}`);
    await lockRunNow(acc, { runId }, new Date(Date.now() + 49 * 3_600_000));
    await markPaid(acc, { runId, payoutDate: "2025-08-03" });
    expect(await urls("payroll.paid")).toContain(`/hr/my-payslip/${ps.id}`);
    expect(await ownPayslip(eng, ps.id)).toMatchObject({ payoutDate: "2025-08-03", status: "PAID" });
    const { buildPayslipPdfData } = await import("../pdf-data");
    expect(await buildPayslipPdfData(db, ps.id)).toMatchObject({ payoutDate: "2025-08-03", status: "PAID" });
  });
});

describe("a correction already paid by a later run", () => {
  it("locks anyway and takes the double payment back next month", async () => {
    const run = async (month: number) => {
      const r = await createRun(acc, { year: 2024, month });
      await computeRun(acc, r);
      return r.runId;
    };
    const jan = await run(1);
    await approve(jan);
    const line = (await slip(jan)).lines.find((l) => l.ruleKind === "BASE")!;
    const d = await openDispute(eng, { payslipLineId: line.id, reason: "ناقص", clientMutationId: randomUUID() });
    await resolveDispute(acc, { disputeId: d.disputeId, outcome: "CARRIED", amount: "9100", reply: "هيتضاف" });
    const feb = await run(2);
    const mar = await run(3);
    await approve(feb);
    await approve(mar);
    const later = new Date(Date.now() + 49 * 3_600_000);
    await lockRunNow(acc, { runId: mar }, later);
    expect((await lockRunNow(acc, { runId: feb }, later)).status).toBe("LOCKED");
    const back = await db.payrollAdjustment.findMany({ where: { sourceRunId: feb } });
    expect(back.map((a) => [a.amount.toFixed(2), a.consumedRunId])).toEqual([["-100.00", null]]);
    expect((await runDetail(acc, feb)).run.status).toBe("LOCKED");
  });
});

describe("office staff with an employee file", () => {
  it("see their own payslip and dispute a line of it; nobody else's", async () => {
    const mine = (
      await db.employee.create({
        data: { userId: acc.userId, code: "EMP-C-ACC", fullName: "المحاسب", hireDate: new Date("2020-01-01") },
      })
    ).id;
    await addSalary(owner, { employeeId: mine, baseSalary: "8000", effectiveFrom: "2020-01-01" });
    const { runId } = await createRun(acc, { year: 2025, month: 8 });
    await computeRun(acc, { runId });
    await approve(runId);
    const ps = await slip(runId, mine);
    expect((await ownPayslips(acc)).map((x) => x.id)).toContain(ps.id);
    const line = (await ownPayslip(acc, ps.id)).lines[0]!;
    const ask = { payslipLineId: line.id, reason: "الأساسي ناقص", clientMutationId: randomUUID() };
    expect((await openDispute(acc, ask)).replay).toBe(false);
    expect((await ownPayslip(acc, ps.id)).disputes).toHaveLength(1);
    expect((await status(ownPayslip(acc, (await slip(runId)).id))).status).toBe(404);
    expect(await ownPayslips(mgr)).toEqual([]);
  });
});
