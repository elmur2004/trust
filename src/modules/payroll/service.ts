/**
 * Payroll runs (docs/modules/08-payroll.md; defaults docs/plans/phase-8.md). Lifecycle:
 *   DRAFT → COMPUTED → ACCOUNTANT_REVIEWED → MANAGER_REVIEWED → (OWNER_APPROVED →) DISPUTE_WINDOW → LOCKED → PAID
 * Recompute until the owner approves (a recompute after a review clears the reviews); every review step re-hashes
 * the inputs (STALE_INPUTS when attendance, reports, salaries or manual lines changed). From the owner's approval the
 * period is frozen (DB `payroll_run_frozen`); during the dispute window only a disputed line can change.
 * Lock order: run row → payslips/lines → custody accounts.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { assertCan, can, roleAllows, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, Forbidden, Locked, NotFound, Validation } from "@/lib/errors";
import { D, payslipTotals, round2, zMoney, zMoneyPositive } from "@/lib/money";
import { asDbDate, dateOnly, todayCairo } from "@/lib/time";
import {
  custodyBalanceOf,
  lockCustodyAccountsOf,
  postPayrollRefundInTx,
  postPayrollReturnInTx,
} from "@/modules/custody/service";
import { notifyRoles, notifyUsers } from "@/modules/notifications/service";
import { getSettings } from "@/modules/settings/service";
import { canonicalInputs, computePayslip, hashInputs } from "./compute";
import { isPayrollFrozen } from "./frozen";
import { currentRunHash, loadRunInputs, monthPeriod, policyOf, runHash } from "./inputs";
import { policyRulesSchema } from "./policy";

const id = z.string().min(1).max(64);
const TX = { timeout: 120_000, maxWait: 20_000 } as const;
const monthLabel = (from: Date) => `${dateOnly(from).slice(5, 7)}/${dateOnly(from).slice(0, 4)}`;

async function lockRun(tx: Tx, runId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "PayrollRun" WHERE "id" = ${runId} FOR UPDATE`;
  if (!rows[0]) throw NotFound("كشف المرتبات");
  return tx.payrollRun.findUniqueOrThrow({ where: { id: runId }, include: { policyVersion: true } });
}
type RunFull = Awaited<ReturnType<typeof lockRun>>;

function assertEditable(run: RunFull) {
  if (isPayrollFrozen(run.status)) throw Locked("الكشف ده اتعتمد؛ مينفعش يتعدل");
}

// ───────── create / compute ─────────

/** A DRAFT run for a calendar month (not in the future), on the latest policy version. */
export async function createRun(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "payroll.prepare");
  const i = z.object({ year: z.number().int().min(2000).max(2100), month: z.number().int().min(1).max(12) }).parse(raw);
  const p = monthPeriod(i.year, i.month);
  if (dateOnly(p.from) > todayCairo())
    throw Validation("مينفعش تعمل كشف لشهر لسه مابدأش", [{ path: ["month"], message: "PAYROLL_FUTURE" }]);
  const policy = await db.policyVersion.findFirst({ orderBy: { versionNo: "desc" }, select: { id: true } });
  if (!policy) throw Conflict("POLICY_MISSING", "مفيش لائحة محفوظة؛ المالك يحفظ اللائحة الأول");
  const s = await getSettings(db, ["payroll.payoutDay", "payroll.disputeWindowHours"]);
  const ny = i.month === 12 ? i.year + 1 : i.year;
  const nm = i.month === 12 ? 1 : i.month + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  const day = Math.min(Math.max(1, Number(s["payroll.payoutDay"])), last);
  return db
    .$transaction(async (tx) => {
      const run = await tx.payrollRun.create({
        data: {
          periodYear: i.year,
          periodMonth: i.month,
          periodFrom: p.from,
          periodTo: p.to,
          policyVersionId: policy.id,
          payoutDate: asDbDate(`${ny}-${String(nm).padStart(2, "0")}-${String(day).padStart(2, "0")}`),
          windowHours: Number(s["payroll.disputeWindowHours"]),
          createdById: ctx.userId,
        },
        select: { id: true },
      });
      await audit(tx, {
        actorId: ctx.userId,
        action: "payroll.create",
        entityType: "PayrollRun",
        entityId: run.id,
        after: { year: i.year, month: i.month },
      });
      return { runId: run.id };
    })
    .catch((e: unknown) => {
      if ((e as { code?: string }).code === "P2002") throw Conflict("RUN_EXISTS", "كشف الشهر ده موجود بالفعل");
      throw e;
    });
}

/** Computes every payslip (latest policy version); manual lines are kept; reviews are cleared. */
async function computeInTx(tx: Tx, run: RunFull) {
  const latest = await tx.policyVersion.findFirstOrThrow({ orderBy: { versionNo: "desc" } });
  const policy = policyOf(latest);
  const items = await loadRunInputs(tx, run);
  const existing = await tx.payslip.findMany({
    where: { runId: run.id },
    select: { id: true, employeeId: true, _count: { select: { comments: true } } },
  });
  const keep = new Set(items.map((x) => x.employee.id));
  for (const p of existing.filter((x) => !keep.has(x.employeeId))) {
    await tx.payslipLine.deleteMany({ where: { payslipId: p.id } });
    if (p._count.comments === 0) await tx.payslip.delete({ where: { id: p.id } });
    else
      await tx.payslip.update({
        where: { id: p.id },
        data: { earnings: 0, deductions: 0, net: 0, hasExceptions: true, anomalies: ["NO_SALARY"], inputsHash: null },
      });
  }
  const hashes: { employeeId: string; hash: string }[] = [];
  let earnings = D("0");
  let deductions = D("0");
  for (const x of items) {
    const c = computePayslip(canonicalInputs(x.inputs), policy); // lines in a fixed order
    const hash = hashInputs(x.inputs, policy);
    hashes.push({ employeeId: x.employee.id, hash });
    const data = {
      employeeNameSnapshot: x.employee.fullName,
      employeeCodeSnapshot: x.employee.code,
      jobTitleSnapshot: x.employee.jobTitle,
      baseSalary: c.base,
      allowances: c.allowances,
      earnings: c.earnings,
      deductions: c.deductions,
      net: c.net,
      hasExceptions: c.hasExceptions,
      anomalies: c.anomalies,
      inputsHash: hash,
      paymentMethodSnapshot: x.employee.paymentMethod,
      bankNameSnapshot: x.employee.bankName,
      bankAccountNoSnapshot: x.employee.bankAccountNo,
    };
    const ps = await tx.payslip.upsert({
      where: { runId_employeeId: { runId: run.id, employeeId: x.employee.id } },
      create: { runId: run.id, employeeId: x.employee.id, ...data },
      update: data,
      select: { id: true },
    });
    await tx.payslipLine.deleteMany({ where: { payslipId: ps.id } });
    if (c.lines.length)
      await tx.payslipLine.createMany({
        data: c.lines.map((l) => ({
          payslipId: ps.id,
          lineKey: l.lineKey,
          kind: l.kind,
          ruleKind: l.ruleKind,
          label: l.label,
          qty: l.qty,
          rate: l.rate,
          amount: l.amount,
          evidenceType: l.evidenceType,
          evidenceId: l.evidenceId,
          isManual: l.isManual,
          note: l.note,
        })),
      });
    earnings = earnings.plus(c.earnings);
    deductions = deductions.plus(c.deductions);
  }
  const hash = runHash(latest.id, hashes);
  await tx.payrollRun.update({
    where: { id: run.id },
    data: {
      status: "COMPUTED",
      policyVersionId: latest.id,
      inputsHash: hash,
      computedAt: new Date(),
      computeRevision: { increment: 1 },
      totalEarnings: round2(earnings),
      totalDeductions: round2(deductions),
      totalNet: round2(earnings.minus(deductions)),
      accountantReviewedAt: null,
      accountantReviewedById: null,
      managerReviewedAt: null,
      managerReviewedById: null,
    },
  });
  return { payslips: items.length, hash, revision: run.computeRevision + 1 };
}

export async function computeRun(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "payroll.prepare");
  const { runId } = z.object({ runId: id }).parse(raw);
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, runId);
    assertEditable(run);
    const r = await computeInTx(tx, run);
    await audit(tx, {
      actorId: ctx.userId,
      action: "payroll.compute",
      entityType: "PayrollRun",
      entityId: runId,
      after: { revision: r.revision, payslips: r.payslips, inputsHash: r.hash },
    });
    return { runId, ...r };
  }, TX);
}

// ───────── accountant edits (COMPUTED only; a reviewed run is sent back first) ─────────

function assertComputed(run: RunFull) {
  assertEditable(run);
  if (run.status === "DRAFT") throw Conflict("RUN_NOT_COMPUTED", "احسب المرتبات الأول");
  if (run.status !== "COMPUTED") throw Conflict("RUN_IN_REVIEW", "الكشف في المراجعة؛ لازم يرجع للمحاسب الأول");
}

async function payslipOf(tx: Tx, ctx: Ctx, runId: string, employeeId: string) {
  const p = await tx.payslip.findUnique({
    where: { runId_employeeId: { runId, employeeId } },
    select: { id: true, employee: { select: { userId: true } } },
  });
  if (!p) throw NotFound("القسيمة");
  if (p.employee.userId === ctx.userId && ctx.role !== "OWNER") throw Forbidden(); // nobody edits their own pay
  return p;
}

const manualInput = z.object({
  runId: id,
  employeeId: id,
  kind: z.enum(["EARNING", "DEDUCTION"]),
  label: z.string().trim().min(2).max(120),
  amount: zMoneyPositive,
  note: z.string().trim().min(3).max(300),
});

/** A bonus, advance repayment, penalty… with a note; kept across recomputes. */
export async function addManualLine(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "payroll.prepare");
  const i = manualInput.parse(raw);
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, i.runId);
    assertComputed(run);
    const p = await payslipOf(tx, ctx, i.runId, i.employeeId);
    const lineKey = `MANUAL:${randomUUID()}`;
    await tx.payslipLine.create({
      data: {
        payslipId: p.id,
        lineKey,
        kind: i.kind,
        ruleKind: "MANUAL",
        label: i.label,
        qty: 1,
        rate: i.amount,
        amount: i.amount,
        isManual: true,
        note: i.note,
      },
    });
    await computeInTx(tx, run);
    await audit(tx, {
      actorId: ctx.userId,
      action: "payroll.manualLine",
      entityType: "Payslip",
      entityId: p.id,
      after: { lineKey, kind: i.kind, label: i.label, amount: i.amount, note: i.note },
    });
    return { lineKey };
  }, TX);
}

export async function removeManualLine(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "payroll.prepare");
  const { lineId } = z.object({ lineId: id }).parse(raw);
  return db.$transaction(async (tx) => {
    const head = await tx.payslipLine.findUnique({
      where: { id: lineId },
      select: { isManual: true, ruleKind: true, payslip: { select: { runId: true, employeeId: true } } },
    });
    if (!head || !head.isManual) throw NotFound("السطر");
    const run = await lockRun(tx, head.payslip.runId);
    assertComputed(run);
    const p = await payslipOf(tx, ctx, run.id, head.payslip.employeeId);
    const before = await tx.payslipLine.findUniqueOrThrow({ where: { id: lineId } });
    await tx.payslipLine.delete({ where: { id: lineId } });
    await computeInTx(tx, run);
    await audit(tx, {
      actorId: ctx.userId,
      action: head.ruleKind === "CUSTODY" ? "payroll.custodyDeduction" : "payroll.manualLine",
      entityType: "Payslip",
      entityId: p.id,
      before: { lineKey: before.lineKey, label: before.label, amount: before.amount },
      after: { removed: true },
    });
    return { removed: true };
  }, TX);
}

/** Deduct part of the employee's custody balance from this payslip (posted as a custody RETURN when the run locks). */
export async function setCustodyDeduction(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "payroll.prepare");
  const i = z
    .object({
      runId: id,
      employeeId: id,
      amount: zMoneyPositive.nullable(),
      note: z.string().trim().max(300).optional(),
    })
    .parse(raw);
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, i.runId);
    assertComputed(run);
    const p = await payslipOf(tx, ctx, i.runId, i.employeeId);
    const lineKey = `CUSTODY:${i.employeeId}`;
    const before = await tx.payslipLine.findUnique({ where: { payslipId_lineKey: { payslipId: p.id, lineKey } } });
    if (before) await tx.payslipLine.delete({ where: { id: before.id } });
    if (i.amount) {
      const balance = await custodyBalanceOf(tx, i.employeeId);
      if (D(i.amount).gt(balance))
        throw Validation("المبلغ أكبر من رصيد العهدة", [
          { path: ["amount"], message: "CUSTODY_OVER_BALANCE", balance: balance.toFixed(2) },
        ]);
      await tx.payslipLine.create({
        data: {
          payslipId: p.id,
          lineKey,
          kind: "DEDUCTION",
          ruleKind: "CUSTODY",
          label: "خصم من رصيد العهدة",
          qty: 1,
          rate: i.amount,
          amount: i.amount,
          isManual: true,
          note: i.note?.trim() || "رد عهدة من المرتب",
        },
      });
    }
    await computeInTx(tx, run);
    await audit(tx, {
      actorId: ctx.userId,
      action: "payroll.custodyDeduction",
      entityType: "Payslip",
      entityId: p.id,
      before: before ? { amount: before.amount } : null,
      after: { amount: i.amount },
    });
    return { amount: i.amount };
  }, TX);
}

/** Each employee with an account is told about their own payslip (links.ts sends every role to its own page). */
async function notifyPayslipOwners(tx: Tx, runId: string, n: { type: string; title: string; body: string }) {
  const slips = await tx.payslip.findMany({
    where: { runId, employee: { userId: { not: null } } },
    select: { id: true, employee: { select: { userId: true } } },
  });
  for (const p of slips) await notifyUsers(tx, [p.employee.userId!], { ...n, url: `/hr/my-payslip/${p.id}` });
}

// ───────── delete a run made by mistake ─────────

/**
 * A run the owner never approved (wrong month) is removed with its payslips and comments (their text stays in the
 * audit log), so no reminders follow it. Not by someone with an open comment about their own pay, unless the owner.
 */
export async function deleteRun(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "payroll.prepare");
  const { runId } = z.object({ runId: id }).parse(raw);
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, runId);
    assertEditable(run);
    const comments = await tx.payrollComment.findMany({
      where: { runId },
      orderBy: { createdAt: "asc" },
      select: { authorId: true, authorRole: true, text: true, createdAt: true, payslipId: true, lineKey: true },
    });
    const aboutMe = await tx.payrollComment.count({
      where: { runId, resolvedAt: null, payslip: { employee: { userId: ctx.userId } } },
    });
    if (aboutMe && ctx.role !== "OWNER") throw Forbidden();
    await tx.payrollComment.deleteMany({ where: { runId } });
    await tx.payslipLine.deleteMany({ where: { payslip: { runId } } });
    const { count } = await tx.payslip.deleteMany({ where: { runId } });
    await tx.payrollRun.delete({ where: { id: runId } });
    await audit(tx, {
      actorId: ctx.userId,
      action: "payroll.delete",
      entityType: "PayrollRun",
      entityId: runId,
      before: {
        year: run.periodYear,
        month: run.periodMonth,
        status: run.status,
        payslips: count,
        totalNet: run.totalNet,
        comments, // the review stays readable in the audit log
      },
    });
    return { deleted: true as const };
  }, TX);
}

// ───────── comments ─────────

const canReview = (ctx: Ctx) =>
  can(ctx, "payroll.prepare") || can(ctx, "payroll.reviewManager") || can(ctx, "payroll.approveOwner");

export async function addComment(ctx: Ctx, raw: unknown) {
  if (!canReview(ctx)) throw Forbidden();
  const i = z
    .object({
      runId: id,
      payslipId: id.optional().nullable(),
      lineKey: z.string().max(200).optional().nullable(),
      text: z.string().trim().min(2).max(1000),
    })
    .parse(raw);
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, i.runId);
    if (run.status === "LOCKED" || run.status === "PAID") throw Locked("الكشف اتقفل");
    let subject: string | null = null;
    if (i.payslipId) {
      const p = await tx.payslip.findUnique({
        where: { id: i.payslipId },
        select: { runId: true, employee: { select: { userId: true } } },
      });
      if (!p || p.runId !== run.id) throw NotFound("القسيمة");
      subject = p.employee.userId;
      if (i.lineKey) {
        const l = await tx.payslipLine.findUnique({
          where: { payslipId_lineKey: { payslipId: i.payslipId, lineKey: i.lineKey } },
          select: { id: true },
        });
        if (!l) throw NotFound("السطر");
      }
    } else if (i.lineKey) throw Validation("السطر لازم يكون في قسيمة", [{ path: ["lineKey"], message: "VALIDATION" }]);
    const c = await tx.payrollComment.create({
      data: {
        runId: run.id,
        payslipId: i.payslipId ?? null,
        lineKey: i.lineKey ?? null,
        authorId: ctx.userId,
        authorRole: ctx.role,
        text: i.text,
      },
      select: { id: true },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "payroll.comment",
      entityType: "PayrollComment",
      entityId: c.id,
      after: { runId: run.id, payslipId: i.payslipId ?? null, lineKey: i.lineKey ?? null },
    });
    // the accountants — never the author, never the person the comment is about
    const to = await tx.user.findMany({ where: { role: "ACCOUNTANT", banned: false }, select: { id: true } });
    await notifyUsers(
      tx,
      to.map((u) => u.id).filter((u) => u !== ctx.userId && u !== subject),
      { type: "payroll.comment", title: "تعليق على المرتبات", body: i.text.slice(0, 120), url: `/payroll/${run.id}` },
    );
    return { commentId: c.id };
  });
}

export async function resolveComment(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "payroll.prepare");
  const { commentId } = z.object({ commentId: id }).parse(raw);
  return db.$transaction(async (tx) => {
    const c = await tx.payrollComment.findUnique({
      where: { id: commentId },
      select: { runId: true, payslip: { select: { employee: { select: { userId: true } } } } },
    });
    if (!c) throw NotFound("التعليق");
    const run = await lockRun(tx, c.runId);
    if (run.status === "LOCKED" || run.status === "PAID") throw Locked("الكشف اتقفل");
    // a comment about your own pay is resolved by someone else
    if (c.payslip?.employee.userId === ctx.userId && ctx.role !== "OWNER") throw Forbidden();
    const r = await tx.payrollComment.updateMany({
      where: { id: commentId, resolvedAt: null },
      data: { resolvedAt: new Date(), resolvedById: ctx.userId },
    });
    if (r.count !== 1) throw Conflict("COMMENT_CLOSED", "التعليق اتقفل قبل كده");
    await audit(tx, {
      actorId: ctx.userId,
      action: "payroll.comment",
      entityType: "PayrollComment",
      entityId: commentId,
      after: { resolved: true },
    });
    return { commentId };
  });
}

// ───────── review chain ─────────

async function assertFresh(tx: Tx, run: RunFull) {
  const h = await currentRunHash(tx, run, policyOf(run.policyVersion));
  if (h !== run.inputsHash)
    throw Conflict(
      "STALE_INPUTS",
      "فيه بيانات اتغيرت بعد آخر حساب (حضور، تقارير، مرتبات أو سطور يدوية)؛ احسب المرتبات تاني",
    );
}

async function assertNoOpenComments(tx: Tx, runId: string) {
  const n = await tx.payrollComment.count({ where: { runId, resolvedAt: null } });
  if (n) throw Conflict("COMMENTS_OPEN", "فيه تعليقات لسه مفتوحة؛ رجّع الكشف للمحاسب يحلها", { open: n });
}

/** Accountant: COMPUTED → ACCOUNTANT_REVIEWED (fresh inputs, no blocking anomalies, no open comments). */
export async function accountantReview(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "payroll.prepare");
  const { runId } = z.object({ runId: id }).parse(raw);
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, runId);
    assertEditable(run);
    if (run.status !== "COMPUTED") throw Conflict("RUN_STATE", "الكشف مش في مرحلة مراجعة المحاسب");
    await assertFresh(tx, run);
    const blocked = await tx.payslip.findMany({
      where: { runId, OR: [{ anomalies: { has: "NEGATIVE_NET" } }, { anomalies: { has: "OPEN_EXCEPTIONS" } }] },
      select: { employeeNameSnapshot: true, anomalies: true },
    });
    if (blocked.length)
      throw Conflict("PAYROLL_BLOCKED", "فيه قسايم محتاجة تتحل الأول (صافي بالسالب أو استثناءات حضور مفتوحة)", {
        payslips: blocked.map((b) => ({ name: b.employeeNameSnapshot, anomalies: b.anomalies })),
      });
    await assertNoOpenComments(tx, runId);
    await tx.payrollRun.update({
      where: { id: runId },
      data: { status: "ACCOUNTANT_REVIEWED", accountantReviewedAt: new Date(), accountantReviewedById: ctx.userId },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "payroll.review",
      entityType: "PayrollRun",
      entityId: runId,
      after: { step: "ACCOUNTANT", inputsHash: run.inputsHash },
    });
    await notifyRoles(
      tx,
      ["MANAGER"],
      {
        type: "payroll.review",
        title: "مرتبات محتاجة مراجعتك",
        body: monthLabel(run.periodFrom),
        url: `/payroll/${runId}`,
      },
      { exceptUserId: ctx.userId },
    );
    return { status: "ACCOUNTANT_REVIEWED" as const };
  }, TX);
}

/** Manager: ACCOUNTANT_REVIEWED → MANAGER_REVIEWED. */
export async function managerReview(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "payroll.reviewManager");
  const { runId } = z.object({ runId: id }).parse(raw);
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, runId);
    if (run.status !== "ACCOUNTANT_REVIEWED") throw Conflict("RUN_STATE", "الكشف مش في مرحلة مراجعة المدير");
    await assertFresh(tx, run);
    await assertNoOpenComments(tx, runId);
    await tx.payrollRun.update({
      where: { id: runId },
      data: { status: "MANAGER_REVIEWED", managerReviewedAt: new Date(), managerReviewedById: ctx.userId },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "payroll.review",
      entityType: "PayrollRun",
      entityId: runId,
      after: { step: "MANAGER", inputsHash: run.inputsHash },
    });
    await notifyRoles(
      tx,
      ["OWNER"],
      {
        type: "payroll.review",
        title: "مرتبات مستنية اعتمادك",
        body: monthLabel(run.periodFrom),
        url: `/payroll/${runId}`,
      },
      { exceptUserId: ctx.userId },
    );
    return { status: "MANAGER_REVIEWED" as const };
  }, TX);
}

/** Owner: MANAGER_REVIEWED → DISPUTE_WINDOW (the period freezes; employees see their payslips for the window). */
export async function ownerApprove(ctx: Ctx, raw: unknown, now = new Date()) {
  assertCan(ctx, "payroll.approveOwner");
  const { runId } = z.object({ runId: id }).parse(raw);
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, runId);
    if (run.status !== "MANAGER_REVIEWED") throw Conflict("RUN_STATE", "الكشف لسه ماخلصش المراجعة");
    // approval freezes every day of the period. Days that have not happened yet would be frozen before anyone is
    // marked late or absent on them, and a flagged check-in on such a day would be refused by the freeze.
    if (dateOnly(run.periodTo) >= todayCairo(now))
      throw Conflict("PAYROLL_PERIOD_OPEN", "الشهر لسه مخلصش؛ الكشف بيتعتمد بعد آخر يوم فيه");
    await assertFresh(tx, run);
    await assertNoOpenComments(tx, runId);
    const hours = run.windowHours ?? 48;
    const endsAt = new Date(now.getTime() + hours * 3_600_000);
    await tx.payrollRun.update({
      where: { id: runId },
      data: {
        status: "DISPUTE_WINDOW",
        ownerApprovedAt: now,
        ownerApprovedById: ctx.userId,
        disputeWindowEndsAt: endsAt,
      },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "payroll.approve",
      entityType: "PayrollRun",
      entityId: runId,
      after: { inputsHash: run.inputsHash, disputeWindowEndsAt: endsAt.toISOString() },
    });
    await notifyPayslipOwners(tx, runId, {
      type: "payroll.payslip",
      title: "قسيمة المرتب جاهزة",
      body: `مرتب ${monthLabel(run.periodFrom)} — عندك ${hours} ساعة لو عندك اعتراض`,
    });
    return { status: "DISPUTE_WINDOW" as const, disputeWindowEndsAt: endsAt.toISOString() };
  }, TX);
}

/** Manager/owner: back to the accountant (COMPUTED) with a comment; the reviews are cleared. */
export async function sendBack(ctx: Ctx, raw: unknown) {
  if (!can(ctx, "payroll.reviewManager") && !can(ctx, "payroll.approveOwner")) throw Forbidden();
  const i = z.object({ runId: id, text: z.string().trim().min(3).max(1000) }).parse(raw);
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, i.runId);
    if (run.status !== "ACCOUNTANT_REVIEWED" && run.status !== "MANAGER_REVIEWED")
      throw Conflict("RUN_STATE", "الكشف مش في مرحلة المراجعة");
    await tx.payrollComment.create({
      data: { runId: run.id, authorId: ctx.userId, authorRole: ctx.role, text: i.text },
    });
    await tx.payrollRun.update({
      where: { id: run.id },
      data: {
        status: "COMPUTED",
        accountantReviewedAt: null,
        accountantReviewedById: null,
        managerReviewedAt: null,
        managerReviewedById: null,
      },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "payroll.sendBack",
      entityType: "PayrollRun",
      entityId: run.id,
      before: { status: run.status },
      after: { status: "COMPUTED", text: i.text },
    });
    await notifyRoles(
      tx,
      ["ACCOUNTANT"],
      { type: "payroll.sendBack", title: "المرتبات رجعت لك", body: i.text.slice(0, 120), url: `/payroll/${run.id}` },
      { exceptUserId: ctx.userId },
    );
    return { status: "COMPUTED" as const };
  }, TX);
}

// ───────── lock / paid ─────────

/** DISPUTE_WINDOW → LOCKED once the window has ended: custody deductions post their RETURN, adjustments are consumed. */
async function lockInTx(tx: Tx, runId: string, actorId: string | null, now: Date) {
  const run = await lockRun(tx, runId);
  if (run.status !== "DISPUTE_WINDOW") return { skipped: true as const, status: run.status };
  if (!run.disputeWindowEndsAt || now < run.disputeWindowEndsAt)
    throw Conflict("WINDOW_OPEN", "فترة الاعتراض لسه ماخلصتش");
  const negative = await tx.payslip.count({ where: { runId, net: { lt: 0 } } });
  if (negative) throw Conflict("NEGATIVE_NET", "فيه قسيمة صافيها بالسالب؛ مينفعش الكشف يتقفل");
  const actor = actorId ?? run.ownerApprovedById!;
  const custody = await tx.payslipLine.findMany({
    where: { ruleKind: "CUSTODY", payslip: { runId } },
    orderBy: { id: "asc" },
    select: { id: true, amount: true, payslip: { select: { employeeId: true } } },
  });
  await lockCustodyAccountsOf(
    tx,
    custody.filter((l) => l.amount.gt(0)).map((l) => l.payslip.employeeId),
  );
  for (const l of custody) {
    if (!l.amount.gt(0)) continue;
    // what a carried dispute on this line gives back with the next run was never repaid: it stays held as custody
    const carried = await tx.payrollAdjustment.aggregate({
      where: { sourceDispute: { payslipLineId: l.id }, amount: { gt: 0 } },
      _sum: { amount: true },
    });
    const repaid = round2(D(l.amount.toString()).minus(carried._sum.amount?.toString() ?? "0"));
    if (!repaid.gt(0)) continue;
    const r = await postPayrollReturnInTx(tx, {
      employeeId: l.payslip.employeeId,
      amount: repaid.toFixed(2),
      payslipLineId: l.id,
      actorId: actor,
      note: `خصم من مرتب ${monthLabel(run.periodFrom)}`,
    });
    // deducted from pay but no longer held as custody: paid back with the next run
    const short = round2(r.short);
    if (short.gt(0))
      await tx.payrollAdjustment.create({
        data: {
          employeeId: l.payslip.employeeId,
          amount: short,
          reason: `فرق خصم العهدة — الرصيد وقت القفل كان أقل (${monthLabel(run.periodFrom)})`,
          sourceRunId: runId,
          createdById: actor,
        },
      });
  }
  const adj = await tx.payslipLine.findMany({
    where: { ruleKind: "ADJUSTMENT", payslip: { runId } },
    orderBy: { id: "asc" },
    select: { evidenceId: true, kind: true, amount: true, payslip: { select: { employeeId: true } } },
  });
  const ids: string[] = [];
  let takenBack = 0;
  for (const l of adj) {
    if (!l.evidenceId) continue;
    ids.push(l.evidenceId);
    const consumed = await tx.payrollAdjustment.updateMany({
      where: { id: l.evidenceId, consumedRunId: null },
      data: { consumedRunId: runId },
    });
    if (consumed.count) continue;
    // Another run paid (or deducted) this correction first, and an approved run cannot be computed again: this run
    // locks as the employee saw it, and the second settlement is reversed in the next run.
    const amount = l.kind === "EARNING" ? l.amount.negated() : l.amount;
    if (amount.isZero()) continue;
    takenBack += 1;
    await tx.payrollAdjustment.create({
      data: {
        employeeId: l.payslip.employeeId,
        amount,
        reason: `تسوية اتحسبت مرتين في مرتب ${monthLabel(run.periodFrom)}`,
        sourceRunId: runId,
        createdById: actor,
      },
    });
  }
  if (takenBack)
    await notifyRoles(tx, ["ACCOUNTANT", "OWNER"], {
      type: "payroll.adjusted",
      title: "تسوية اتحسبت مرتين",
      body: `مرتب ${monthLabel(run.periodFrom)}: الفرق هيتسوّى في الكشف الجاي`,
      url: `/payroll/${runId}`,
    });
  await tx.payrollRun.update({ where: { id: runId }, data: { status: "LOCKED", lockedAt: now } });
  await audit(tx, {
    actorId: actor,
    action: "payroll.lock",
    entityType: "PayrollRun",
    entityId: runId,
    after: { custodyReturns: custody.length, adjustments: ids.length, byJob: actorId === null },
  });
  await notifyRoles(tx, ["ACCOUNTANT", "OWNER"], {
    type: "payroll.lock",
    title: "كشف المرتبات اتقفل",
    body: monthLabel(run.periodFrom),
    url: `/payroll/${runId}`,
  });
  return { skipped: false as const, status: "LOCKED" as const };
}

export async function lockRunNow(ctx: Ctx, raw: unknown, now = new Date()) {
  assertCan(ctx, "payroll.prepare");
  const { runId } = z.object({ runId: id }).parse(raw);
  return db.$transaction((tx) => lockInTx(tx, runId, ctx.userId, now), TX);
}

/** Worker (every 15 min): locks every run whose window has ended; one failing run never stops the others. */
export async function lockDueRuns(now = new Date()) {
  const due = await db.payrollRun.findMany({
    where: { status: "DISPUTE_WINDOW", disputeWindowEndsAt: { lte: now } },
    select: { id: true },
  });
  const out: { runId: string; ok: boolean; error?: string }[] = [];
  for (const r of due)
    try {
      await db.$transaction((tx) => lockInTx(tx, r.id, null, now), TX);
      out.push({ runId: r.id, ok: true });
    } catch (e) {
      out.push({ runId: r.id, ok: false, error: (e as Error).message });
    }
  return out;
}

export async function markPaid(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "payroll.prepare");
  const i = z.object({ runId: id, payoutDate: z.iso.date().optional().nullable() }).parse(raw);
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, i.runId);
    if (run.status !== "LOCKED") throw Conflict("RUN_STATE", "الكشف لازم يتقفل الأول");
    const payout = i.payoutDate ?? (run.payoutDate ? dateOnly(run.payoutDate) : todayCairo());
    await tx.payrollRun.update({
      where: { id: run.id },
      data: { status: "PAID", payoutDate: asDbDate(payout), paidAt: new Date(), paidById: ctx.userId },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "payroll.paid",
      entityType: "PayrollRun",
      entityId: run.id,
      after: { payoutDate: payout },
    });
    await notifyPayslipOwners(tx, run.id, {
      type: "payroll.paid",
      title: "المرتب اتصرف",
      body: `مرتب ${monthLabel(run.periodFrom)}`,
    });
    return { status: "PAID" as const, payoutDate: payout };
  });
}

// ───────── disputes ─────────

const disputeInput = z.object({
  payslipLineId: id,
  reason: z.string().trim().min(3).max(1000),
  clientMutationId: z.string().uuid(),
  capturedAt: z.iso.datetime({ offset: true }).optional().nullable(),
});

/** The employee disputes a line of their own payslip during the window (idempotent by clientMutationId). */
export async function openDispute(ctx: Ctx, raw: unknown, now = new Date()) {
  if (!roleAllows(ctx.role, "payroll.dispute")) throw Forbidden();
  const i = disputeInput.parse(raw);
  const prev = await db.payrollDispute.findUnique({
    where: { clientMutationId: i.clientMutationId },
    select: { id: true, createdById: true },
  });
  if (prev) {
    if (prev.createdById !== ctx.userId) throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم قبل كده");
    return { disputeId: prev.id, replay: true };
  }
  const line = await db.payslipLine.findUnique({
    where: { id: i.payslipLineId },
    select: {
      id: true,
      label: true,
      payslipId: true,
      payslip: {
        select: {
          employee: { select: { userId: true } },
          run: { select: { id: true, status: true, disputeWindowEndsAt: true } },
        },
      },
    },
  });
  if (!line) throw NotFound("السطر");
  assertCan(ctx, "payroll.dispute", { ownerUserId: line.payslip.employee.userId ?? "" });
  const run = line.payslip.run;
  if (run.status !== "DISPUTE_WINDOW" || !run.disputeWindowEndsAt || now >= run.disputeWindowEndsAt)
    throw Conflict("DISPUTE_CLOSED", "فترة الاعتراض خلصت");
  const corrected = await db.payrollDispute.findFirst({
    where: { payslipLineId: line.id, status: "APPROVED" },
    select: { id: true },
  });
  if (corrected) throw Conflict("DISPUTE_DONE", "السطر ده اتصحح بعد اعتراض قبل كده");
  return db
    .$transaction(async (tx) => {
      const d = await tx.payrollDispute.create({
        data: {
          payslipId: line.payslipId,
          payslipLineId: line.id,
          reason: i.reason,
          createdById: ctx.userId,
          clientMutationId: i.clientMutationId,
          capturedAt: i.capturedAt ? new Date(i.capturedAt) : null,
        },
        select: { id: true },
      });
      await audit(tx, {
        actorId: ctx.userId,
        action: "payroll.dispute",
        entityType: "PayrollDispute",
        entityId: d.id,
        after: { payslipLineId: line.id, reason: i.reason },
      });
      await notifyRoles(tx, ["ACCOUNTANT"], {
        type: "payroll.dispute",
        title: "اعتراض على قسيمة مرتب",
        body: `${line.label} — ${i.reason.slice(0, 80)}`,
        url: `/payroll/${run.id}?tab=disputes`,
      });
      return { disputeId: d.id, replay: false };
    })
    .catch(async (e: unknown) => {
      if ((e as { code?: string }).code === "P2002") {
        const again = await db.payrollDispute.findUnique({
          where: { clientMutationId: i.clientMutationId },
          select: { id: true, createdById: true },
        });
        if (again && again.createdById === ctx.userId) return { disputeId: again.id, replay: true };
        throw Conflict("DISPUTE_OPEN", "فيه اعتراض مفتوح على السطر ده بالفعل");
      }
      if (String((e as Error).message).includes("dispute window"))
        throw Conflict("DISPUTE_CLOSED", "فترة الاعتراض خلصت");
      throw e;
    });
}

const resolveInput = z
  .object({
    disputeId: id,
    outcome: z.enum(["ADJUSTED", "REJECTED", "CARRIED"]),
    /** ADJUSTED / CARRIED: the line's correct amount. */
    amount: zMoney.optional().nullable(),
    reply: z.string().trim().min(3).max(1000),
  })
  .superRefine((v, c) => {
    if (v.outcome !== "REJECTED" && (v.amount === undefined || v.amount === null))
      c.addIssue({ code: "custom", path: ["amount"], message: "AMOUNT_REQUIRED" });
  });

/**
 * The accountant answers: ADJUSTED (only during the window: the line becomes the given amount, the payslip and run
 * totals follow, the owner is told), CARRIED (the difference goes to the next run as an adjustment), or REJECTED.
 */
export async function resolveDispute(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "payroll.prepare");
  const i = resolveInput.parse(raw);
  return db.$transaction(async (tx) => {
    const head = await tx.payrollDispute.findUnique({
      where: { id: i.disputeId },
      select: { payslip: { select: { runId: true } } },
    });
    if (!head) throw NotFound("الاعتراض");
    const run = await lockRun(tx, head.payslip.runId);
    await tx.$queryRaw`SELECT "id" FROM "PayrollDispute" WHERE "id" = ${i.disputeId} FOR UPDATE`;
    const d = await tx.payrollDispute.findUniqueOrThrow({
      where: { id: i.disputeId },
      select: {
        id: true,
        status: true,
        createdById: true,
        payslipId: true,
        payslipLine: { select: { id: true, kind: true, label: true, amount: true, ruleKind: true } },
        payslip: { select: { employeeId: true, employee: { select: { userId: true } } } },
      },
    });
    if (d.status !== "PENDING") throw Conflict("DISPUTE_RESOLVED", "الاعتراض ده اتقفل");
    if (d.payslip.employee.userId === ctx.userId && ctx.role !== "OWNER") throw Forbidden();
    const line = d.payslipLine;
    if (i.outcome !== "REJECTED" && !line) throw Validation("الاعتراض مش على سطر", [{ message: "DISPUTE_NO_LINE" }]);
    if (i.outcome === "ADJUSTED" && line!.ruleKind === "CUSTODY")
      throw Conflict("CUSTODY_ADJUST", "خصم العهدة مايتعدلش بعد الاعتماد؛ رحّل الفرق للشهر الجاي");
    if (i.outcome === "ADJUSTED") {
      if (run.status !== "DISPUTE_WINDOW")
        throw Conflict("ADJUST_CLOSED", "الكشف اتقفل؛ رحّل الفرق للشهر الجاي بدل التعديل");
      await tx.payslipLine.update({
        where: { id: line!.id },
        data: { qty: 1, rate: i.amount!, amount: round2(i.amount!), note: `اتعدّل بعد اعتراض: ${i.reply}` },
      });
      const lines = await tx.payslipLine.findMany({
        where: { payslipId: d.payslipId },
        select: { kind: true, amount: true },
      });
      const t = payslipTotals(lines.map((l) => ({ kind: l.kind, amount: l.amount.toString() })));
      if (t.net.isNegative()) throw Validation("الصافي هيبقى بالسالب", [{ message: "NEGATIVE_NET" }]);
      await tx.payslip.update({
        where: { id: d.payslipId },
        data: { earnings: t.earnings, deductions: t.deductions, net: t.net, adjustedAfterApproval: true },
      });
      const all = await tx.payslip.aggregate({
        where: { runId: run.id },
        _sum: { earnings: true, deductions: true, net: true },
      });
      await tx.payrollRun.update({
        where: { id: run.id },
        data: {
          totalEarnings: round2(all._sum.earnings ?? "0"),
          totalDeductions: round2(all._sum.deductions ?? "0"),
          totalNet: round2(all._sum.net ?? "0"),
        },
      });
      await notifyRoles(tx, ["OWNER"], {
        type: "payroll.adjusted",
        title: "قسيمة اتعدلت بعد الاعتماد",
        body: `${line!.label}: ${round2(i.amount!).toFixed(2)}`,
        url: `/payroll/${run.id}?tab=disputes`,
      });
    }
    if (i.outcome === "CARRIED") {
      const old = D(line!.amount.toString());
      const fixed = round2(i.amount!);
      // a deduction that should have been smaller is paid back; an earning that should have been bigger is paid
      let delta = round2(line!.kind === "DEDUCTION" ? old.minus(fixed) : fixed.minus(old));
      // more custody to take back is next month's own deduction: here it would leave the custody account untouched
      if (line!.ruleKind === "CUSTODY" && delta.isNegative())
        throw Validation("خصم العهدة الزيادة يتسجل في كشف الشهر الجاي", [
          { path: ["amount"], message: "CUSTODY_MORE" },
        ]);
      if (delta.isZero()) throw Validation("مفيش فرق يترحّل", [{ path: ["amount"], message: "NO_DIFFERENCE" }]);
      // a locked run already owes back what custody could not take from this line; only the rest is new
      if (line!.ruleKind === "CUSTODY" && delta.gt(0) && (run.status === "LOCKED" || run.status === "PAID")) {
        const posted = await tx.custodyTransaction.findUnique({
          where: { payslipLineId: line!.id },
          select: { amount: true },
        });
        const short = old.minus(posted?.amount.toString() ?? "0");
        delta = round2(delta.gt(short) ? delta.minus(short) : D("0"));
        // the lock had taken this part off the custody account; paid back with the salary, it is held again
        if (delta.gt(0))
          await postPayrollRefundInTx(tx, {
            employeeId: d.payslip.employeeId,
            amount: delta.toFixed(2),
            actorId: ctx.userId,
            note: `رجوع جزء من خصم العهدة بعد اعتراض على مرتب ${monthLabel(run.periodFrom)}`,
          });
      }
      if (!delta.isZero())
        await tx.payrollAdjustment.create({
          data: {
            employeeId: d.payslip.employeeId,
            amount: delta,
            reason: `اعتراض على "${line!.label}"`,
            sourceRunId: run.id,
            sourceDisputeId: d.id,
            createdById: ctx.userId,
          },
        });
    }
    await tx.payrollDispute.update({
      where: { id: d.id },
      data: {
        status: i.outcome === "REJECTED" ? "REJECTED" : "APPROVED",
        outcome: i.outcome,
        resolution: i.reply,
        resolvedById: ctx.userId,
        resolvedAt: new Date(),
      },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "payroll.disputeResolve",
      entityType: "PayrollDispute",
      entityId: d.id,
      after: { outcome: i.outcome, amount: i.amount ?? null, reply: i.reply },
    });
    await notifyUsers(tx, [d.createdById], {
      type: "payroll.disputeResolved",
      title: "اترد على اعتراضك",
      body: i.reply.slice(0, 120),
      url: `/hr/my-payslip/${d.payslipId}`,
    });
    return { outcome: i.outcome };
  }, TX);
}

// ───────── policy ─────────

/** Owner: every save is a new immutable PolicyVersion; runs pick it up at their next compute. */
export async function savePolicy(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "payroll.policy");
  const i = z
    .object({
      daysPerMonth: z.number().int().min(1).max(31),
      rules: policyRulesSchema,
      note: z.string().trim().max(500).optional().nullable(),
    })
    .parse(raw);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('payroll-policy'))`;
    const last = await tx.policyVersion.findFirst({ orderBy: { versionNo: "desc" }, select: { versionNo: true } });
    const v = await tx.policyVersion.create({
      data: {
        versionNo: (last?.versionNo ?? 0) + 1,
        rules: i.rules,
        daysPerMonth: i.daysPerMonth,
        note: i.note ?? null,
        createdById: ctx.userId,
      },
      select: { id: true, versionNo: true },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "payroll.policy",
      entityType: "PolicyVersion",
      entityId: v.id,
      after: { versionNo: v.versionNo, daysPerMonth: i.daysPerMonth, rules: i.rules },
    });
    return v;
  });
}

/** Daily reminders: the role that holds each run in review; the accountant when a window closes within 24 h. */
export async function payrollReminders(now = new Date()) {
  const runs = await db.payrollRun.findMany({
    where: { status: { in: ["COMPUTED", "ACCOUNTANT_REVIEWED", "MANAGER_REVIEWED", "DISPUTE_WINDOW"] } },
    select: { id: true, status: true, periodFrom: true, disputeWindowEndsAt: true },
  });
  let sent = 0;
  await db.$transaction(async (tx) => {
    for (const r of runs) {
      const holder =
        r.status === "COMPUTED"
          ? (["ACCOUNTANT"] as const)
          : r.status === "ACCOUNTANT_REVIEWED"
            ? (["MANAGER"] as const)
            : r.status === "MANAGER_REVIEWED"
              ? (["OWNER"] as const)
              : r.disputeWindowEndsAt && r.disputeWindowEndsAt.getTime() - now.getTime() < 24 * 3_600_000
                ? (["ACCOUNTANT"] as const)
                : null;
      if (!holder) continue;
      sent += await notifyRoles(tx, [...holder], {
        type: "payroll.reminder",
        title: r.status === "DISPUTE_WINDOW" ? "فترة الاعتراض بتخلص النهارده" : "المرتبات مستنياك",
        body: monthLabel(r.periodFrom),
        url: `/payroll/${r.id}`,
      });
    }
  });
  return sent;
}
