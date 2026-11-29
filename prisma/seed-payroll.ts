/**
 * Phase 8 seed through the real services: policy v1 (the spec's defaults), salaries for every employee but the owner
 * (one raise mid-October, one bank transfer, a new hire on 15 October without a system account), October 2026
 * attendance evidence (lates, an absence, a missed location check, a missing report, approved overtime), and the
 * October run computed with a manual bonus and a custody deduction — ready for the review chain.
 * Idempotent: skipped when a payroll run exists.
 */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../src/generated/prisma/client";
import type { Ctx } from "../src/lib/auth/permissions";
import { asDbDate, cairoTimeToUtc } from "../src/lib/time";
import { addSalary, createEmployee, updateEmployee } from "../src/modules/employees/service";
import { decideOvertime, requestOvertime } from "../src/modules/payroll/overtime";
import { DEFAULT_POLICY_RULES } from "../src/modules/payroll/policy";
import { addManualLine, computeRun, createRun, savePolicy, setCustodyDeduction } from "../src/modules/payroll/service";

export async function seedPayroll(db: PrismaClient) {
  if ((await db.payrollRun.count()) > 0) return { seeded: false };
  const user = (username: string) =>
    db.user.findUniqueOrThrow({ where: { username }, select: { id: true, employee: { select: { id: true } } } });
  const [amr, mahmoud, ahmed, shaimaa, youssef, hassan, nour] = await Promise.all(
    ["amr", "mahmoud", "ahmed.acc", "shaimaa", "youssef", "hassan.store", "nour"].map(user),
  );
  const owner: Ctx = { userId: amr!.id, role: "OWNER" };
  const manager: Ctx = { userId: mahmoud!.id, role: "MANAGER" };
  const acc: Ctx = { userId: ahmed!.id, role: "ACCOUNTANT" };
  const villa = await db.project.findUniqueOrThrow({ where: { code: "PRJ-2026-0001" }, select: { id: true } });

  if (!(await db.policyVersion.count()))
    await savePolicy(owner, { daysPerMonth: 30, rules: DEFAULT_POLICY_RULES, note: "النسخة الأولى من اللائحة" });

  // ── salaries (the accountant's own salary is entered by the owner)
  const salaries: [typeof amr, string, string][] = [
    [mahmoud, "25000", "2000"],
    [ahmed, "15000", "1000"],
    [shaimaa, "12000", "1000"],
    [youssef, "11000", "500"],
    [hassan, "8000", "0"],
    [nour, "10000", "0"],
  ];
  for (const [u, base, allowances] of salaries)
    if (u?.employee)
      await addSalary(u === ahmed ? owner : acc, {
        employeeId: u.employee.id,
        baseSalary: base,
        allowances,
        effectiveFrom: "2025-01-01",
      });
  await addSalary(acc, {
    employeeId: youssef!.employee!.id,
    baseSalary: "12500",
    allowances: "500",
    effectiveFrom: "2026-10-16",
    note: "زيادة بعد التقييم",
  });
  const accEmp = await db.employee.findUniqueOrThrow({
    where: { id: ahmed!.employee!.id },
    select: { fullName: true, jobTitle: true, phone: true, scheduleId: true },
  });
  await updateEmployee(owner, {
    employeeId: ahmed!.employee!.id,
    fullName: accEmp.fullName,
    jobTitle: accEmp.jobTitle,
    phone: accEmp.phone,
    scheduleId: accEmp.scheduleId,
    paymentMethod: "BANK_TRANSFER",
    bankName: "بنك مصر",
    bankAccountNo: "1520001234567",
  });
  const office = await db.workSchedule.findFirst({ where: { name: "دوام المكتب" }, select: { id: true } });
  const sayed = await createEmployee(acc, {
    fullName: "عم سيد عبد الحميد",
    jobTitle: "عامل نظافة المكتب",
    hireDate: "2026-10-15",
    scheduleId: office?.id ?? null,
    paymentMethod: "CASH",
  });
  await addSalary(acc, { employeeId: sayed.employeeId, baseSalary: "4500", effectiveFrom: "2026-10-15" });

  // ── October 2026 evidence (site schedule 08:00–16:00)
  const day = async (employeeId: string, d: string, inAt: string, outAt: string | null, late = 0) =>
    db.attendanceDay.create({
      data: {
        employeeId,
        workDate: asDbDate(d),
        status: late ? "LATE" : "PRESENT",
        firstIn: cairoTimeToUtc(d, inAt),
        lastOut: outAt ? cairoTimeToUtc(d, outAt) : null,
        lateMinutes: late,
        workedMinutes: 480,
        source: "FIELD",
      },
    });
  const exception = async (
    employeeId: string,
    d: string,
    kind: "LATE_ARRIVAL" | "ABSENCE" | "PING_MISSED",
    note: string,
  ) => {
    const x = await db.attendanceException.create({
      data: {
        employeeId,
        workDate: asDbDate(d),
        kind,
        dedupeKey: `${kind}:${employeeId}:${d}:seed`,
        projectId: villa.id,
      },
    });
    await db.attendanceException.update({
      where: { id: x.id },
      data: {
        status: "CONFIRMED",
        resolutionKind: "CONFIRM",
        resolvedAt: new Date(),
        resolvedById: manager.userId,
        resolution: note,
      },
    });
  };
  const sh = shaimaa!.employee!.id;
  const yo = youssef!.employee!.id;
  await day(sh, "2026-10-05", "08:40", "16:05", 40);
  await exception(sh, "2026-10-05", "LATE_ARRIVAL", "الطريق كان واقف بس متأخرة فعلاً");
  await exception(sh, "2026-10-12", "ABSENCE", "ماجتش ومابلغتش");
  await day(sh, "2026-10-19", "08:00", "16:00");
  await exception(sh, "2026-10-19", "PING_MISSED", "التشييك فات وماردتش");
  await day(sh, "2026-10-20", "08:00", "18:00");
  await day(yo, "2026-10-07", "09:10", "16:00", 70);
  await exception(yo, "2026-10-07", "LATE_ARRIVAL", "اتأخر ساعة وعشرة");
  await db.dailyReport.create({
    data: { projectId: villa.id, authorId: shaimaa!.id, workDate: asDbDate("2026-10-14"), status: "MISSING" },
  });
  const ot = await requestOvertime(manager, {
    employeeId: sh,
    workDate: "2026-10-20",
    minutes: 120,
    reason: "صب سقف الدور الأول",
    clientMutationId: randomUUID(),
  });
  await decideOvertime(owner, { requestId: ot.requestId, decision: "APPROVED", note: "تمام" });

  // ── the October run: computed, a manual bonus, a custody deduction
  const { runId } = await createRun(acc, { year: 2026, month: 10 });
  await computeRun(acc, { runId });
  await addManualLine(acc, {
    runId,
    employeeId: yo,
    kind: "EARNING",
    label: "مكافأة تشطيب الصالة",
    amount: "500",
    note: "خلص الصالة قبل الميعاد",
  });
  await setCustodyDeduction(acc, { runId, employeeId: sh, amount: "500", note: "رد جزء من العهدة" });
  return { seeded: true, runId };
}
