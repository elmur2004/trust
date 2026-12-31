/**
 * Loads a run's compute inputs inside the caller's transaction: every employee with a salary in force during the
 * period and employed in it. The pure `computePayslip` never touches the DB.
 */
import "server-only";
import { createHash } from "node:crypto";
import type { Tx } from "@/lib/db";
import { asDbDate, cairoTimeToUtc, dateOnly } from "@/lib/time";
import { hashInputs, type PayslipInputs } from "./compute";
import { measuredOvertime } from "./measured";
import { policyRulesSchema, type Policy } from "./policy";

export interface RunRow {
  id: string;
  periodFrom: Date;
  periodTo: Date;
}

export interface EmployeeInputs {
  employee: {
    id: string;
    code: string;
    fullName: string;
    jobTitle: string | null;
    userId: string | null;
    paymentMethod: "CASH" | "BANK_TRANSFER" | "INSTAPAY" | "CHEQUE" | "ONLINE";
    bankName: string | null;
    bankAccountNo: string | null;
  };
  inputs: PayslipInputs;
}

export const policyOf = (v: { daysPerMonth: number; rules: unknown }): Policy => ({
  daysPerMonth: v.daysPerMonth,
  rules: policyRulesSchema.parse(v.rules),
});

export async function loadRunInputs(tx: Tx, run: RunRow): Promise<EmployeeInputs[]> {
  const from = run.periodFrom;
  const to = run.periodTo;
  const emps = await tx.employee.findMany({
    where: {
      OR: [
        {
          hireDate: { lte: to },
          AND: [{ OR: [{ endDate: null }, { endDate: { gte: from } }] }],
          salaryHistory: { some: { effectiveFrom: { lte: to }, voidedAt: null } },
        },
        // owed a correction from an earlier month (e.g. a dispute carried after they left)
        {
          payrollAdjustments: {
            some: { OR: [{ consumedRunId: null }, { consumedRunId: run.id }], sourceRun: { periodTo: { lt: from } } },
          },
        },
      ],
    },
    orderBy: { code: "asc" },
    select: {
      id: true,
      code: true,
      fullName: true,
      jobTitle: true,
      userId: true,
      hireDate: true,
      endDate: true,
      paymentMethod: true,
      bankName: true,
      bankAccountNo: true,
      schedule: { select: { startTime: true, endTime: true, weekendDays: true } },
      salaryHistory: {
        where: { effectiveFrom: { lte: to }, voidedAt: null },
        orderBy: { effectiveFrom: "asc" },
        select: { effectiveFrom: true, baseSalary: true, allowances: true },
      },
    },
  });
  if (emps.length === 0) return [];
  const ids = emps.map((e) => e.id);
  const userIds = emps.map((e) => e.userId).filter((x): x is string => !!x);
  const autoClosed = await tx.attendanceSession.findMany({
    where: {
      OR: [{ autoClosed: true }, { closedById: { not: null } }],
      workDate: { gte: from, lte: to },
      user: { employee: { id: { in: ids } } },
    },
    select: { workDate: true, user: { select: { employee: { select: { id: true } } } } },
  });
  // a forgotten check-out closed by the system, or by a manager afterwards, is never overtime: nobody saw the
  // employee leave at that time
  const forgot = new Set(autoClosed.map((s) => `${s.user.employee?.id}|${dateOnly(s.workDate)}`));
  const systemClosed = new Set(forgot);
  // a day the office corrected by hand: its departure is the known one; without a departure it stays unverifiable
  const corrected = new Map<string, Date>();
  const live = new Map<string, { outAt: Date | null }>();
  for (const m of await tx.manualAttendance.findMany({
    where: { employeeId: { in: ids }, workDate: { gte: from, lte: to }, cancelledAt: null },
    select: { employeeId: true, workDate: true, outAt: true },
  })) {
    const key = `${m.employeeId}|${dateOnly(m.workDate)}`;
    live.set(key, { outAt: m.outAt });
    if (m.outAt) {
      corrected.set(key, m.outAt);
      forgot.delete(key);
    } else forgot.add(key);
  }
  const [holidays, days, exceptions, leaves, reports, overtime, manual, adjustments] = await Promise.all([
    tx.holiday.findMany({ where: { date: { gte: from, lte: to } }, select: { date: true } }),
    tx.attendanceDay.findMany({
      where: { employeeId: { in: ids }, workDate: { gte: from, lte: to } },
      select: {
        id: true,
        employeeId: true,
        workDate: true,
        lateMinutes: true,
        earlyLeaveMinutes: true,
        lastOut: true,
        status: true,
      },
    }),
    tx.attendanceException.findMany({
      where: {
        employeeId: { in: ids },
        workDate: { gte: from, lte: to },
        kind: { in: ["LATE_ARRIVAL", "EARLY_LEAVE", "ABSENCE", "PING_MISSED"] },
        status: { in: ["OPEN", "CONFIRMED"] },
      },
      select: { id: true, employeeId: true, workDate: true, kind: true, status: true },
    }),
    tx.leaveRecord.findMany({
      where: { employeeId: { in: ids }, from: { lte: to }, to: { gte: from } },
      select: { id: true, employeeId: true, from: true, to: true, type: true },
    }),
    userIds.length
      ? tx.dailyReport.findMany({
          where: {
            authorId: { in: userIds },
            workDate: { gte: from, lte: to },
            status: { in: ["MISSING", "REJECTED", "SUBMITTED", "INCOMPLETE"] },
          },
          select: { id: true, authorId: true, workDate: true, status: true },
        })
      : Promise.resolve([]),
    tx.overtimeRequest.findMany({
      where: { employeeId: { in: ids }, workDate: { gte: from, lte: to }, status: "APPROVED" },
      select: {
        id: true,
        employeeId: true,
        workDate: true,
        minutes: true,
        scheduleStart: true,
        scheduleEnd: true,
      },
    }),
    tx.payslipLine.findMany({
      where: { isManual: true, payslip: { runId: run.id, employeeId: { in: ids } } },
      select: {
        lineKey: true,
        kind: true,
        ruleKind: true,
        label: true,
        amount: true,
        note: true,
        payslip: { select: { employeeId: true } },
      },
    }),
    tx.payrollAdjustment.findMany({
      where: {
        employeeId: { in: ids },
        OR: [{ consumedRunId: null }, { consumedRunId: run.id }],
        sourceRun: { periodTo: { lt: from } },
      },
      select: { id: true, employeeId: true, amount: true, reason: true },
    }),
  ]);
  const holidayDates = holidays.map((h) => dateOnly(h.date));
  return emps.map((e) => {
    const sched = e.schedule;
    const endFor = (workDate: string) => (sched ? cairoTimeToUtc(workDate, sched.endTime) : null);
    const inputs: PayslipInputs = {
      employee: {
        id: e.id,
        hasUser: !!e.userId,
        // part of the hash: a bank change after the compute makes the run stale; approved runs keep the snapshot
        payment: { method: e.paymentMethod, bankName: e.bankName, bankAccountNo: e.bankAccountNo },
        hireDate: dateOnly(e.hireDate),
        endDate: e.endDate ? dateOnly(e.endDate) : null,
      },
      period: { from: dateOnly(from), to: dateOnly(to) },
      salaries: e.salaryHistory.map((s) => ({
        effectiveFrom: dateOnly(s.effectiveFrom),
        base: s.baseSalary.toFixed(2),
        allowances: s.allowances.toFixed(2),
      })),
      schedule: sched ? { startTime: sched.startTime, endTime: sched.endTime, weekendDays: sched.weekendDays } : null,
      holidays: holidayDates,
      days: days
        .filter((d) => d.employeeId === e.id)
        .map((d) => {
          const workDate = dateOnly(d.workDate);
          const end = endFor(workDate);
          const key = `${e.id}|${workDate}`;
          const out = corrected.get(key) ?? d.lastOut;
          const after =
            !forgot.has(key) && end && out && out > end ? Math.floor((out.getTime() - end.getTime()) / 60_000) : 0;
          return {
            id: d.id,
            workDate,
            lateMinutes: d.lateMinutes,
            earlyLeaveMinutes: d.earlyLeaveMinutes,
            overtimeMinutes: after,
            present: d.status === "PRESENT" || d.status === "LATE" || d.status === "INCOMPLETE",
          };
        }),
      exceptions: exceptions
        .filter((x) => x.employeeId === e.id)
        .map((x) => ({
          id: x.id,
          workDate: dateOnly(x.workDate),
          kind: x.kind as PayslipInputs["exceptions"][number]["kind"],
          status: x.status as "OPEN" | "CONFIRMED",
        })),
      leaves: leaves
        .filter((l) => l.employeeId === e.id)
        .map((l) => ({
          id: l.id,
          from: dateOnly(l.from),
          to: dateOnly(l.to),
          type: l.type as PayslipInputs["leaves"][number]["type"],
        })),
      reports: reports
        .filter((r) => !!e.userId && r.authorId === e.userId)
        .map((r) => ({
          id: r.id,
          workDate: dateOnly(r.workDate),
          status: r.status as PayslipInputs["reports"][number]["status"],
        })),
      overtime: overtime
        .filter((o) => o.employeeId === e.id)
        .map((o) => {
          const workDate = dateOnly(o.workDate);
          const key = `${e.id}|${workDate}`;
          const measured = measuredOvertime({
            workDate,
            hasUser: !!e.userId,
            scheduleEnd: o.scheduleEnd,
            manual: live.get(key) ?? null,
            lastOut: days.find((d) => d.employeeId === e.id && dateOnly(d.workDate) === workDate)?.lastOut ?? null,
            autoClosed: systemClosed.has(key),
          });
          const limit = measured === "unverified" ? 0 : measured;
          // only when the day now shows less than was approved, so other runs keep their hash
          const capped = limit !== null && limit < o.minutes ? { measured: limit } : {};
          // only when it is not today's schedule, for the same reason
          const recorded = o.scheduleEnd ? { startTime: o.scheduleStart!, endTime: o.scheduleEnd } : null;
          const moved =
            recorded?.startTime !== sched?.startTime || recorded?.endTime !== sched?.endTime
              ? { schedule: recorded }
              : {};
          return { id: o.id, workDate, minutes: o.minutes, ...capped, ...moved };
        }),
      manual: manual
        .filter((m) => m.payslip.employeeId === e.id)
        .map((m) => ({
          lineKey: m.lineKey,
          kind: m.kind,
          ruleKind: m.ruleKind as "MANUAL" | "CUSTODY",
          label: m.label,
          amount: m.amount.toFixed(2),
          note: m.note ?? "",
        })),
      adjustments: adjustments
        .filter((a) => a.employeeId === e.id)
        .map((a) => ({ id: a.id, amount: a.amount.toFixed(2), reason: a.reason })),
    };
    return {
      employee: {
        id: e.id,
        code: e.code,
        fullName: e.fullName,
        jobTitle: e.jobTitle,
        userId: e.userId,
        paymentMethod: e.paymentMethod,
        bankName: e.bankName,
        bankAccountNo: e.bankAccountNo,
      },
      inputs,
    };
  });
}

/** The run-level hash: every payslip's input hash, in employee order, with the policy version. */
export function runHash(policyVersionId: string, items: { employeeId: string; hash: string }[]) {
  return createHash("sha256")
    .update(
      JSON.stringify({
        policyVersionId,
        payslips: [...items]
          .sort((a, b) => a.employeeId.localeCompare(b.employeeId))
          .map((x) => [x.employeeId, x.hash]),
      }),
    )
    .digest("hex");
}

/** Fresh hash of a run's inputs right now (the stale-inputs check before each review step). */
export async function currentRunHash(tx: Tx, run: RunRow & { policyVersionId: string }, policy: Policy) {
  const items = await loadRunInputs(tx, run);
  return runHash(
    run.policyVersionId,
    items.map((x) => ({ employeeId: x.employee.id, hash: hashInputs(x.inputs, policy) })),
  );
}

export const monthPeriod = (year: number, month: number) => {
  const from = `${year}-${String(month).padStart(2, "0")}-01`;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: asDbDate(from), to: asDbDate(`${year}-${String(month).padStart(2, "0")}-${last}`) };
};
