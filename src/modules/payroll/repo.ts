/**
 * Payroll reads. Staff (payroll.view) see runs and payslips; an employee sees only their own payslip, only from the
 * dispute window on, and never reviewer comments (`ownPayslips` / `ownPayslip`, the "self" DTO).
 */
import "server-only";
import { assertCan, LIST, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { NotFound } from "@/lib/errors";
import { round2 } from "@/lib/money";
import { dateOnly } from "@/lib/time";
import { custodyBalanceOf } from "@/modules/custody/service";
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
  return {
    run: headDto(r),
    openComments,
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
  return {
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
      run: { select: { periodYear: true, periodMonth: true, status: true, disputeWindowEndsAt: true } },
      _count: { select: { disputes: { where: { status: "PENDING" } } } },
    },
  });
  return rows.map((p) => ({
    id: p.id,
    year: p.run.periodYear,
    month: p.run.periodMonth,
    status: p.run.status,
    net: p.net.toFixed(2),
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
          run: { select: { periodYear: true, periodMonth: true, status: true, disputeWindowEndsAt: true } },
        },
      })
    : null;
  if (!p) throw NotFound("القسيمة");
  const open =
    p.run.status === "DISPUTE_WINDOW" && !!p.run.disputeWindowEndsAt && p.run.disputeWindowEndsAt > new Date();
  return {
    id: p.id,
    year: p.run.periodYear,
    month: p.run.periodMonth,
    status: p.run.status,
    windowEndsAt: open ? p.run.disputeWindowEndsAt!.toISOString() : null,
    canDispute: open,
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
      employee: { select: { id: true, fullName: true, userId: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    workDate: dateOnly(r.workDate),
    minutes: r.minutes,
    reason: r.reason,
    status: r.status,
    note: r.decisionNote,
    employee: { id: r.employee.id, name: r.employee.fullName },
    own: r.employee.userId === ctx.userId,
    mine: r.createdById === ctx.userId,
  }));
}
