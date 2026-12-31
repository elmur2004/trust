/**
 * Payroll reads. Staff (payroll.view) see runs and payslips; an employee sees only their own payslip, only from the
 * dispute window on, and never reviewer comments (`ownPayslips` / `ownPayslip`, the "self" DTO).
 */
import "server-only";
import { assertCan, LIST, roleAllows, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { NotFound } from "@/lib/errors";
import { round2 } from "@/lib/money";
import { asDbDate, dateOnly } from "@/lib/time";
import { measuredNow } from "./overtime";
import { dayDetail } from "@/modules/attendance/repo";
import { custodyBalanceOf } from "@/modules/custody/service";
import { PAYROLL_FROZEN } from "./frozen";
import { policyRulesSchema } from "./policy";

const VISIBLE_TO_EMPLOYEE = ["DISPUTE_WINDOW", "LOCKED", "PAID"] as const;

const runHead = {
  id: true,
  periodYear: true,
  periodMonth: true,
  periodFrom: true,
  periodTo: true,
  status: true,
  computedAt: true,
  computeRevision: true,
  disputeWindowEndsAt: true,
  lockedAt: true,
  payoutDate: true,
  paidAt: true,
  totalEarnings: true,
  totalDeductions: true,
  totalNet: true,
  accountantReviewedAt: true,
  managerReviewedAt: true,
  ownerApprovedAt: true,
  policyVersion: { select: { versionNo: true } },
} as const;

const headDto = (r: {
  id: string;
  periodYear: number;
  periodMonth: number;
  periodFrom: Date;
  periodTo: Date;
  status: string;
  computedAt: Date | null;
  computeRevision: number;
  disputeWindowEndsAt: Date | null;
  lockedAt: Date | null;
  payoutDate: Date | null;
  paidAt: Date | null;
  totalEarnings: { toFixed(n: number): string };
  totalDeductions: { toFixed(n: number): string };
  totalNet: { toFixed(n: number): string };
  accountantReviewedAt: Date | null;
  managerReviewedAt: Date | null;
  ownerApprovedAt: Date | null;
  policyVersion: { versionNo: number };
}) => ({
  id: r.id,
  year: r.periodYear,
  month: r.periodMonth,
  from: dateOnly(r.periodFrom),
  to: dateOnly(r.periodTo),
  status: r.status,
  computedAt: r.computedAt?.toISOString() ?? null,
  revision: r.computeRevision,
  windowEndsAt: r.disputeWindowEndsAt?.toISOString() ?? null,
  lockedAt: r.lockedAt?.toISOString() ?? null,
  payoutDate: r.payoutDate ? dateOnly(r.payoutDate) : null,
  paidAt: r.paidAt?.toISOString() ?? null,
  earnings: r.totalEarnings.toFixed(2),
  deductions: r.totalDeductions.toFixed(2),
  net: r.totalNet.toFixed(2),
  reviewedAt: {
    accountant: r.accountantReviewedAt?.toISOString() ?? null,
    manager: r.managerReviewedAt?.toISOString() ?? null,
    owner: r.ownerApprovedAt?.toISOString() ?? null,
  },
  policyVersion: r.policyVersion.versionNo,
});
export type RunHeadDTO = ReturnType<typeof headDto>;

export async function listRuns(ctx: Ctx) {
  assertCan(ctx, "payroll.view");
  const rows = await db.payrollRun.findMany({
    orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
    take: 36,
    select: { ...runHead, _count: { select: { payslips: true } } },
  });
  return rows.map((r) => ({ ...headDto(r), payslips: r._count.payslips }));
}

/** One run: payslips exception-first (deductions, anomalies, manual lines), the clean ones counted apart. */
export async function runDetail(ctx: Ctx, runId: string) {
  assertCan(ctx, "payroll.view");
  const r = await db.payrollRun.findUnique({ where: { id: runId }, select: runHead });
  if (!r) throw NotFound("كشف المرتبات");
  const payslips = await db.payslip.findMany({
    where: { runId },
    orderBy: [{ hasExceptions: "desc" }, { employeeNameSnapshot: "asc" }],
    select: {
      id: true,
      employeeId: true,
      employeeNameSnapshot: true,
      employeeCodeSnapshot: true,
      jobTitleSnapshot: true,
      earnings: true,
      deductions: true,
      net: true,
      hasExceptions: true,
      anomalies: true,
      adjustedAfterApproval: true,
      employee: { select: { paymentMethod: true } },
      _count: { select: { disputes: { where: { status: "PENDING" } }, comments: { where: { resolvedAt: null } } } },
    },
  });
  const comments = await db.payrollComment.findMany({
    where: { runId, payslipId: null },
    orderBy: { createdAt: "asc" },
    select: { id: true, text: true, authorRole: true, createdAt: true, resolvedAt: true, authorId: true },
  });
  const authors = await db.user.findMany({
    where: { id: { in: [...new Set(comments.map((c) => c.authorId))] } },
    select: { id: true, name: true },
  });
  const disputes = await db.payrollDispute.findMany({
    where: { payslip: { runId } },
    orderBy: [{ status: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      status: true,
      outcome: true,
      reason: true,
      resolution: true,
      createdAt: true,
      payslip: { select: { id: true, employeeNameSnapshot: true } },
      payslipLine: { select: { id: true, label: true, amount: true, kind: true } },
    },
  });
  const openComments = await db.payrollComment.count({ where: { runId, resolvedAt: null } });
  // a run the owner never approved can be removed (made for the wrong month)
  const deletable = !(PAYROLL_FROZEN as readonly string[]).includes(r.status);
  return {
    run: headDto(r),
    openComments,
    deletable,
    payslips: payslips.map((p) => ({
      id: p.id,
      employeeId: p.employeeId,
      name: p.employeeNameSnapshot,
      code: p.employeeCodeSnapshot,
      jobTitle: p.jobTitleSnapshot,
      earnings: p.earnings.toFixed(2),
      deductions: p.deductions.toFixed(2),
      net: p.net.toFixed(2),
      hasDeductions: p.deductions.gt(0),
      hasExceptions: p.hasExceptions,
      anomalies: p.anomalies,
      adjusted: p.adjustedAfterApproval,
      paymentMethod: p.employee.paymentMethod,
      pendingDisputes: p._count.disputes,
      openComments: p._count.comments,
    })),
    comments: comments.map((c) => ({
      id: c.id,
      text: c.text,
      role: c.authorRole,
      author: authors.find((a) => a.id === c.authorId)?.name ?? "",
      at: c.createdAt.toISOString(),
      resolved: !!c.resolvedAt,
    })),
    disputes: disputes.map((d) => ({
      id: d.id,
      status: d.status,
      outcome: d.outcome,
      reason: d.reason,
      resolution: d.resolution,
      at: d.createdAt.toISOString(),
      payslipId: d.payslip.id,
      employee: d.payslip.employeeNameSnapshot,
      line: d.payslipLine
        ? {
            id: d.payslipLine.id,
            label: d.payslipLine.label,
            amount: d.payslipLine.amount.toFixed(2),
            kind: d.payslipLine.kind,
          }
        : null,
    })),
  };
}
export type RunDetailDTO = Awaited<ReturnType<typeof runDetail>>;

const lineDto = (l: {
  id: string;
  lineKey: string;
  kind: string;
  ruleKind: string | null;
  label: string;
  qty: { toFixed(n: number): string };
  rate: { toFixed(n: number): string };
  amount: { toFixed(n: number): string };
  evidenceType: string | null;
  evidenceId: string | null;
  isManual: boolean;
  note: string | null;
}) => ({
  id: l.id,
  lineKey: l.lineKey,
  kind: l.kind as "EARNING" | "DEDUCTION",
  ruleKind: l.ruleKind ?? "MANUAL",
  label: l.label,
  qty: l.qty.toFixed(3),
  rate: l.rate.toFixed(4),
  amount: l.amount.toFixed(2),
  evidenceType: l.evidenceType,
  evidenceId: l.evidenceId,
  isManual: l.isManual,
  note: l.note,
});
export type PayslipLineDTO = ReturnType<typeof lineDto>;

/**
 * Confirmed absences of the month that the payslip does not deduct because of what is known since: the day was
 * corrected or punches arrived (the person was there), or it turned out to be a holiday or weekend.
 */
async function absencesNotDeducted(employeeId: string, from: Date, to: Date, lineKeys: string[]) {
  const confirmed = await db.attendanceException.findMany({
    where: { employeeId, kind: "ABSENCE", status: "CONFIRMED", workDate: { gte: from, lte: to } },
    orderBy: { workDate: "asc" },
    select: { id: true, workDate: true },
  });
  const open = confirmed.filter((x) => !lineKeys.includes(`ABSENCE:${x.id}`));
  if (!open.length) return [];
  const dates = open.map((x) => x.workDate);
  const [days, holidays, emp] = await Promise.all([
    db.attendanceDay.findMany({
      where: { employeeId, workDate: { in: dates }, status: { in: ["PRESENT", "LATE", "INCOMPLETE"] } },
      select: { workDate: true },
    }),
    db.holiday.findMany({ where: { date: { in: dates } }, select: { date: true } }),
    db.employee.findUniqueOrThrow({
      where: { id: employeeId },
      select: { schedule: { select: { weekendDays: true } } },
    }),
  ]);
  const present = new Set(days.map((d) => dateOnly(d.workDate)));
  const off = new Set(holidays.map((h) => dateOnly(h.date)));
  const weekend = emp.schedule?.weekendDays ?? [5];
  return open.flatMap((x) => {
    const workDate = dateOnly(x.workDate);
    const reason =
      off.has(workDate) || weekend.includes(asDbDate(workDate).getUTCDay())
        ? ("NOT_WORK_DAY" as const)
        : present.has(workDate)
          ? ("PRESENT" as const)
          : null;
    return reason ? [{ exceptionId: x.id, workDate, reason }] : [];
  });
}

const lineSelect = {
  id: true,
  lineKey: true,
  kind: true,
  ruleKind: true,
  label: true,
  qty: true,
  rate: true,
  amount: true,
  evidenceType: true,
  evidenceId: true,
  isManual: true,
  note: true,
} as const;

/** A payslip for staff: lines with evidence, comments, disputes, the custody balance available to deduct. */
export async function payslipDetail(ctx: Ctx, payslipId: string) {
  assertCan(ctx, "payroll.view");
  const p = await db.payslip.findUnique({
    where: { id: payslipId },
    select: {
      id: true,
      runId: true,
      employeeId: true,
      employeeNameSnapshot: true,
      employeeCodeSnapshot: true,
      jobTitleSnapshot: true,
      baseSalary: true,
      allowances: true,
      earnings: true,
      deductions: true,
      net: true,
      anomalies: true,
      adjustedAfterApproval: true,
      employee: { select: { userId: true } },
      lines: { orderBy: [{ kind: "desc" }, { lineKey: "asc" }], select: lineSelect },
      run: { select: runHead },
    },
  });
  if (!p) throw NotFound("القسيمة");
  const hideComments = p.employee.userId === ctx.userId && ctx.role !== "OWNER";
  const comments = hideComments
    ? []
    : await db.payrollComment.findMany({
        where: { payslipId },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          text: true,
          authorRole: true,
          lineKey: true,
          createdAt: true,
          resolvedAt: true,
          authorId: true,
        },
      });
  const authors = await db.user.findMany({
    where: { id: { in: [...new Set(comments.map((c) => c.authorId))] } },
    select: { id: true, name: true },
  });
  const disputes = await db.payrollDispute.findMany({
    where: { payslipId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      status: true,
      outcome: true,
      reason: true,
      resolution: true,
      payslipLineId: true,
      createdAt: true,
    },
  });
  const custody = await custodyBalanceOf(db, p.employeeId);
  const notDeducted = await absencesNotDeducted(
    p.employeeId,
    p.run.periodFrom,
    p.run.periodTo,
    p.lines.map((l) => l.lineKey),
  );
  return {
    notDeducted,
    id: p.id,
    run: headDto(p.run),
    employeeId: p.employeeId,
    own: p.employee.userId === ctx.userId,
    name: p.employeeNameSnapshot,
    code: p.employeeCodeSnapshot,
    jobTitle: p.jobTitleSnapshot,
    base: p.baseSalary.toFixed(2),
    allowances: p.allowances.toFixed(2),
    earnings: p.earnings.toFixed(2),
    deductions: p.deductions.toFixed(2),
    net: p.net.toFixed(2),
    anomalies: p.anomalies,
    adjusted: p.adjustedAfterApproval,
    custodyBalance: round2(custody).toFixed(2),
    lines: p.lines.map(lineDto),
    comments: comments.map((c) => ({
      id: c.id,
      text: c.text,
      role: c.authorRole,
      lineKey: c.lineKey,
      author: authors.find((a) => a.id === c.authorId)?.name ?? "",
      at: c.createdAt.toISOString(),
      resolved: !!c.resolvedAt,
    })),
    disputes: disputes.map((d) => ({
      id: d.id,
      status: d.status,
      outcome: d.outcome,
      reason: d.reason,
      resolution: d.resolution,
      lineId: d.payslipLineId,
      at: d.createdAt.toISOString(),
    })),
  };
}
export type PayslipDetailDTO = Awaited<ReturnType<typeof payslipDetail>>;

// ───────── the employee's own payslips ─────────

async function ownEmployee(ctx: Ctx) {
  assertCan(ctx, "payroll.viewOwnPayslip", LIST);
  return db.employee.findUnique({ where: { userId: ctx.userId }, select: { id: true } });
}

export async function ownPayslips(ctx: Ctx) {
  const emp = await ownEmployee(ctx);
  if (!emp) return [];
  const rows = await db.payslip.findMany({
    where: { employeeId: emp.id, run: { status: { in: [...VISIBLE_TO_EMPLOYEE] } } },
    orderBy: [{ run: { periodYear: "desc" } }, { run: { periodMonth: "desc" } }],
    take: 24,
    select: {
      id: true,
      net: true,
      run: {
        select: { periodYear: true, periodMonth: true, status: true, disputeWindowEndsAt: true, payoutDate: true },
      },
      _count: { select: { disputes: { where: { status: "PENDING" } } } },
    },
  });
  return rows.map((p) => ({
    id: p.id,
    year: p.run.periodYear,
    month: p.run.periodMonth,
    status: p.run.status,
    net: p.net.toFixed(2),
    payoutDate: p.run.payoutDate ? dateOnly(p.run.payoutDate) : null,
    windowEndsAt: p.run.status === "DISPUTE_WINDOW" ? (p.run.disputeWindowEndsAt?.toISOString() ?? null) : null,
    pendingDisputes: p._count.disputes,
  }));
}

/** One own payslip: lines (label, qty, amount, evidence date only), own disputes with replies; no comments. */
export async function ownPayslip(ctx: Ctx, payslipId: string) {
  const emp = await ownEmployee(ctx);
  const p = emp
    ? await db.payslip.findFirst({
        where: { id: payslipId, employeeId: emp.id, run: { status: { in: [...VISIBLE_TO_EMPLOYEE] } } },
        select: {
          id: true,
          employeeNameSnapshot: true,
          jobTitleSnapshot: true,
          earnings: true,
          deductions: true,
          net: true,
          lines: { orderBy: [{ kind: "desc" }, { lineKey: "asc" }], select: lineSelect },
          disputes: {
            orderBy: { createdAt: "asc" },
            select: { id: true, status: true, outcome: true, reason: true, resolution: true, payslipLineId: true },
          },
          run: {
            select: {
              periodYear: true,
              periodMonth: true,
              periodFrom: true,
              periodTo: true,
              status: true,
              disputeWindowEndsAt: true,
              payoutDate: true,
            },
          },
        },
      })
    : null;
  if (!p) throw NotFound("القسيمة");
  const notDeducted = await absencesNotDeducted(
    emp!.id,
    p.run.periodFrom,
    p.run.periodTo,
    p.lines.map((l) => l.lineKey),
  );
  const open =
    p.run.status === "DISPUTE_WINDOW" && !!p.run.disputeWindowEndsAt && p.run.disputeWindowEndsAt > new Date();
  return {
    id: p.id,
    year: p.run.periodYear,
    month: p.run.periodMonth,
    status: p.run.status,
    payoutDate: p.run.payoutDate ? dateOnly(p.run.payoutDate) : null,
    notDeducted: notDeducted.map((x) => ({ workDate: x.workDate, reason: x.reason })),
    windowEndsAt: open ? p.run.disputeWindowEndsAt!.toISOString() : null,
    canDispute: open && roleAllows(ctx.role, "payroll.dispute"),
    name: p.employeeNameSnapshot,
    jobTitle: p.jobTitleSnapshot,
    earnings: p.earnings.toFixed(2),
    deductions: p.deductions.toFixed(2),
    net: p.net.toFixed(2),
    lines: p.lines.map((l) => ({
      id: l.id,
      kind: l.kind as "EARNING" | "DEDUCTION",
      ruleKind: l.ruleKind ?? "MANUAL",
      label: l.label,
      qty: l.qty.toFixed(3),
      amount: l.amount.toFixed(2),
      note: l.isManual ? l.note : null,
    })),
    disputes: p.disputes.map((d) => ({
      id: d.id,
      status: d.status,
      outcome: d.outcome,
      reason: d.reason,
      reply: d.resolution,
      lineId: d.payslipLineId,
    })),
  };
}
export type OwnPayslipDTO = Awaited<ReturnType<typeof ownPayslip>>;

// ───────── policy and overtime ─────────

export async function policyVersions(ctx: Ctx) {
  assertCan(ctx, "payroll.view");
  const rows = await db.policyVersion.findMany({ orderBy: { versionNo: "desc" }, take: 20 });
  return rows.map((v) => ({
    id: v.id,
    versionNo: v.versionNo,
    daysPerMonth: v.daysPerMonth,
    rules: policyRulesSchema.parse(v.rules),
    note: v.note,
    at: v.createdAt.toISOString(),
  }));
}

export async function overtimeQueue(ctx: Ctx) {
  assertCan(ctx, "payroll.view");
  const rows = await db.overtimeRequest.findMany({
    orderBy: [{ status: "asc" }, { workDate: "desc" }],
    take: 100,
    select: {
      id: true,
      workDate: true,
      minutes: true,
      reason: true,
      status: true,
      decisionNote: true,
      createdById: true,
      cancelReason: true,
      employee: { select: { id: true, fullName: true, userId: true } },
    },
  });
  const frozen = await db.payrollRun.findMany({
    where: { status: { in: [...PAYROLL_FROZEN] } },
    select: { periodFrom: true, periodTo: true },
  });
  return rows.map((r) => ({
    id: r.id,
    workDate: dateOnly(r.workDate),
    minutes: r.minutes,
    reason: r.reason,
    status: r.status,
    note: r.cancelReason ?? r.decisionNote,
    /** Payroll has approved that day: nothing about the request can change any more. */
    frozen: frozen.some((f) => r.workDate >= f.periodFrom && r.workDate <= f.periodTo),
    employee: { id: r.employee.id, name: r.employee.fullName },
    own: r.employee.userId === ctx.userId,
    mine: r.createdById === ctx.userId,
  }));
}

// ───────── where a payslip line comes from ─────────

export const EVIDENCE_TYPES = [
  "AttendanceException",
  "AttendanceDay",
  "OvertimeRequest",
  "LeaveRecord",
  "PayrollAdjustment",
] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

const who = { select: { id: true, fullName: true } } as const;

/**
 * The record behind a line: the attendance day (of the day itself or of its exception), the overtime request, the
 * leave, or the carried adjustment with its dispute. Staff only; the day is read with attendance.view.
 */
export async function evidenceDetail(ctx: Ctx, type: EvidenceType, id: string) {
  assertCan(ctx, "payroll.view");
  if (type === "AttendanceException" || type === "AttendanceDay") {
    const flagged =
      type === "AttendanceException"
        ? await db.attendanceException.findUnique({
            where: { id },
            select: { workDate: true, employee: who, kind: true, status: true, resolution: true },
          })
        : null;
    const row =
      flagged ??
      (type === "AttendanceDay"
        ? await db.attendanceDay.findUnique({ where: { id }, select: { workDate: true, employee: who } })
        : null);
    if (!row) throw NotFound("اليوم");
    const workDate = dateOnly(row.workDate);
    return {
      type: "day" as const,
      employee: row.employee,
      workDate,
      exception: flagged ? { kind: flagged.kind, status: flagged.status, note: flagged.resolution } : null,
      day: await dayDetail(ctx, row.employee.id, workDate),
    };
  }
  if (type === "OvertimeRequest") {
    const r = await db.overtimeRequest.findUnique({
      where: { id },
      select: {
        employee: who,
        employeeId: true,
        workDate: true,
        minutes: true,
        reason: true,
        status: true,
        decisionNote: true,
        scheduleEnd: true,
      },
    });
    if (!r) throw NotFound("الطلب");
    const { employeeId, scheduleEnd, ...request } = r;
    const emp = await db.employee.findUniqueOrThrow({
      where: { id: employeeId },
      select: { id: true, userId: true },
    });
    // what the day shows now, which is the most that is paid for this request
    const measured = await measuredNow(db, emp, dateOnly(r.workDate), scheduleEnd);
    return {
      type: "overtime" as const,
      ...request,
      workDate: dateOnly(r.workDate),
      measured: measured === "unverified" ? 0 : measured,
    };
  }
  if (type === "LeaveRecord") {
    const r = await db.leaveRecord.findUnique({
      where: { id },
      select: { employee: who, from: true, to: true, type: true, note: true },
    });
    if (!r) throw NotFound("الإجازة");
    return {
      type: "leave" as const,
      employee: r.employee,
      from: dateOnly(r.from),
      to: dateOnly(r.to),
      leaveType: r.type,
      note: r.note,
    };
  }
  const a = await db.payrollAdjustment.findUnique({
    where: { id },
    select: {
      employee: who,
      amount: true,
      reason: true,
      sourceRun: { select: { id: true, periodMonth: true, periodYear: true } },
      sourceDispute: { select: { payslipId: true, reason: true, resolution: true } },
    },
  });
  if (!a) throw NotFound("التسوية");
  return {
    type: "adjustment" as const,
    employee: a.employee,
    amount: a.amount.toFixed(2),
    reason: a.reason,
    run: { id: a.sourceRun.id, month: a.sourceRun.periodMonth, year: a.sourceRun.periodYear },
    dispute: a.sourceDispute,
  };
}
