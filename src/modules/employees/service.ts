/**
 * Employee files (phase 8): profile, the link to a system account, schedule, payment method and bank details,
 * salary history. A salary row is history (insert-only) and never changes a payslip already approved (DB guard).
 * No self-dealing: nobody edits their own file or salary except the owner; linking an office account
 * (owner/manager/accountant) is the owner's; the owner is told of every new file, salary change and bank change.
 */
import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, DomainError, Forbidden, NotFound, Validation } from "@/lib/errors";
import { zMoney, zMoneyPositive } from "@/lib/money";
import { addDays, asDbDate, dateOnly, dmy, todayCairo } from "@/lib/time";
import { linkFingerprintPunches } from "@/modules/attendance/fingerprint";
import { notifyUsers } from "@/modules/notifications/service";
import { isPayrollFrozen } from "@/modules/payroll/frozen";
import { isOfficeRole } from "./roles";

const id = z.string().min(1).max(64);
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

const profile = z.object({
  fullName: z.string().trim().min(3).max(120),
  jobTitle: optText(80),
  phone: optText(20),
  scheduleId: id.optional().nullable(),
  paymentMethod: z.enum(["CASH", "BANK_TRANSFER", "INSTAPAY", "CHEQUE", "ONLINE"]),
  bankName: optText(80),
  bankAccountNo: optText(40),
  fingerprintId: optText(40),
  /** The employee's system account (their own payslip, attendance); unique. */
  userId: id.optional().nullable(),
});

/** A link must point to an existing non-client account; office accounts are linked by the owner only. */
async function checkLink(tx: Tx, ctx: Ctx, userId: string | null | undefined) {
  if (!userId) return;
  const u = await tx.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!u || u.role === "CLIENT")
    throw Validation("الحساب ده مينفعش يتربط بموظف", [{ path: ["userId"], message: "EMPLOYEE_USER_INVALID" }]);
  if (userId === ctx.userId && ctx.role !== "OWNER") throw Forbidden();
  if (isOfficeRole(u.role) && ctx.role !== "OWNER") throw Forbidden();
}

/** Cutting or moving the link of an office account is the owner's too: the self-dealing guards compare it. */
async function checkUnlink(tx: Tx, ctx: Ctx, userId: string | null) {
  if (!userId || ctx.role === "OWNER") return;
  const u = await tx.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (u && isOfficeRole(u.role)) throw Forbidden();
}

async function tellOwner(tx: Tx, ctx: Ctx, title: string, body: string, url: string) {
  const owners = await tx.user.findMany({ where: { role: "OWNER", banned: false }, select: { id: true } });
  await notifyUsers(
    tx,
    owners.map((o) => o.id).filter((x) => x !== ctx.userId),
    { type: "employee.change", title, body, url },
  );
}

const unique = (err: unknown) => {
  if ((err as { code?: string }).code === "P2002") {
    const target = String((err as { meta?: { target?: unknown } }).meta?.target ?? "");
    if (target.includes("userId")) throw Conflict("EMPLOYEE_USER_TAKEN", "الحساب ده مربوط بموظف تاني");
    throw Conflict("EMPLOYEE_DUPLICATE", "رقم البصمة ده مستخدم لموظف تاني");
  }
  throw err;
};

export async function createEmployee(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "employee.manage");
  const i = profile.extend({ hireDate: z.iso.date() }).parse(raw);
  const made = await db.$transaction(async (tx) => {
    await checkLink(tx, ctx, i.userId);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('employee-code'))`;
    const codes = await tx.employee.findMany({ where: { code: { startsWith: "EMP-" } }, select: { code: true } });
    const next = codes.reduce((m, c) => Math.max(m, Number(c.code.slice(4)) || 0), 0) + 1;
    const code = `EMP-${String(next).padStart(4, "0")}`;
    const e = await tx.employee
      .create({
        data: {
          ...i,
          userId: i.userId ?? null,
          code,
          hireDate: asDbDate(i.hireDate),
          scheduleId: i.scheduleId ?? null,
        },
        select: { id: true, code: true },
      })
      .catch(unique);
    await audit(tx, {
      actorId: ctx.userId,
      action: "employee.create",
      entityType: "Employee",
      entityId: e.id,
      after: i,
    });
    await tellOwner(tx, ctx, "موظف جديد اتضاف", `${i.fullName} — ${code}`, `/hr/employees/${e.id}`);
    return { employeeId: e.id, code: e.code };
  });
  await linkFingerprintPunches(made.employeeId); // punches imported before they had this device number
  return made;
}

const FOREVER = "9999-12-31";

/**
 * Hire and end dates decide which days are paid. A change may not touch a month the owner approved for this
 * employee; a month approved without them is settled by hand (the accountant is told).
 */
async function checkEmploymentDates(
  tx: Tx,
  ctx: Ctx,
  emp: { id: string; fullName: string },
  before: { hire: string; end: string | null },
  after: { hire: string; end: string | null },
) {
  if (after.end && after.end < after.hire)
    throw Validation("آخر يوم شغل قبل تاريخ التعيين", [{ path: ["endDate"], message: "END_BEFORE_HIRE" }]);
  const changed: { field: "hireDate" | "endDate"; from: string; to: string }[] = [];
  const hires = [before.hire, after.hire].sort() as [string, string];
  if (hires[0] !== hires[1]) changed.push({ field: "hireDate", from: hires[0], to: addDays(hires[1], -1) });
  const ends = [before.end ?? FOREVER, after.end ?? FOREVER].sort() as [string, string];
  if (ends[0] !== ends[1]) changed.push({ field: "endDate", from: addDays(ends[0], 1), to: ends[1] });
  if (!changed.length) return;
  // shared row locks: an approval running right now finishes first, or sees the new dates
  await tx.$queryRaw`SELECT "id" FROM "PayrollRun" ORDER BY "id" FOR SHARE`;
  const runs = await tx.payrollRun.findMany({
    select: {
      status: true,
      periodFrom: true,
      periodTo: true,
      periodMonth: true,
      periodYear: true,
      payslips: { where: { employeeId: emp.id }, select: { id: true } },
    },
  });
  const byHand: string[] = [];
  for (const r of runs.filter((x) => isPayrollFrozen(x.status)))
    for (const c of changed) {
      if (c.from > dateOnly(r.periodTo) || c.to < dateOnly(r.periodFrom)) continue;
      if (!r.payslips.length) {
        byHand.push(`${r.periodMonth}/${r.periodYear}`);
        continue;
      }
      const code = c.field === "hireDate" ? "HIRE_DATE_IN_PAYROLL" : "END_DATE_IN_PAYROLL";
      throw new DomainError(code, "التاريخ ده بيغيّر قسيمة مرتب اتعتمدت", 423);
    }
  if (byHand.length) {
    const to = await tx.user.findMany({ where: { role: "ACCOUNTANT", banned: false }, select: { id: true } });
    await notifyUsers(
      tx,
      to.map((u) => u.id).filter((x) => x !== ctx.userId),
      {
        type: "salary.backdated",
        title: "تاريخ شغل اتغير في شهر اتعتمد",
        body: `${emp.fullName} — ${[...new Set(byHand)].join("، ")}: سوّيها بسطر في الكشف الجاي`,
        url: `/hr/employees/${emp.id}`,
      },
    );
  }
}

/** Someone who has left: their account is still open, so the owner is offered to close it. */
async function tellLeft(tx: Tx, employeeId: string, name: string, exceptUserId?: string) {
  const owners = await tx.user.findMany({ where: { role: "OWNER", banned: false }, select: { id: true } });
  await notifyUsers(
    tx,
    owners.map((o) => o.id).filter((x) => x !== exceptUserId),
    {
      type: "employee.left",
      title: "موظف ساب الشغل وحسابه لسه شغال",
      body: name,
      url: `/hr/employees/${employeeId}`,
    },
  );
}

/**
 * Daily: whoever's last working day has passed is switched off (no check-in, not in pickers or jobs). `isActive`
 * is written only here and when the file is saved, and always follows the end date.
 */
export async function deactivateLeftEmployees(now = new Date()) {
  const today = asDbDate(todayCairo(now));
  return db.$transaction(async (tx) => {
    const left = await tx.employee.findMany({
      where: { isActive: true, endDate: { lt: today } },
      select: { id: true, fullName: true, endDate: true, user: { select: { banned: true } } },
    });
    for (const e of left) {
      await tx.employee.update({ where: { id: e.id }, data: { isActive: false } });
      await audit(tx, {
        actorId: null,
        action: "employee.update",
        entityType: "Employee",
        entityId: e.id,
        after: { isActive: false, endDate: dateOnly(e.endDate!) },
      });
      if (e.user && !e.user.banned) await tellLeft(tx, e.id, e.fullName);
    }
    return { deactivated: left.length };
  });
}

export async function updateEmployee(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "employee.manage");
  const i = profile
    .extend({ employeeId: id, hireDate: z.iso.date().optional(), endDate: z.iso.date().optional().nullable() })
    .parse(raw);
  const saved = await db.$transaction(async (tx) => {
    const before = await tx.employee.findUnique({ where: { id: i.employeeId } });
    if (!before) throw NotFound("الموظف");
    // nobody edits their own file (schedule, fingerprint id, bank, end date) except the owner
    if (before.userId === ctx.userId && ctx.role !== "OWNER") throw Forbidden();
    const { employeeId, endDate, hireDate, ...rest } = i;
    const userId = rest.userId === undefined ? before.userId : (rest.userId ?? null);
    if (userId !== before.userId) {
      await checkUnlink(tx, ctx, before.userId);
      await checkLink(tx, ctx, userId);
    }
    const dates = {
      hire: hireDate ?? dateOnly(before.hireDate),
      end: endDate || null,
    };
    await checkEmploymentDates(
      tx,
      ctx,
      { id: employeeId, fullName: rest.fullName },
      { hire: dateOnly(before.hireDate), end: before.endDate ? dateOnly(before.endDate) : null },
      dates,
    );
    const isActive = !dates.end || dates.end >= todayCairo();
    await tx.employee
      .update({
        where: { id: employeeId },
        data: {
          ...rest,
          userId,
          scheduleId: rest.scheduleId ?? null,
          hireDate: asDbDate(dates.hire),
          endDate: dates.end ? asDbDate(dates.end) : null,
          isActive,
        },
      })
      .catch(unique);
    if (before.isActive && !isActive && userId) await tellLeft(tx, employeeId, rest.fullName, ctx.userId);
    await audit(tx, {
      actorId: ctx.userId,
      action: "employee.update",
      entityType: "Employee",
      entityId: employeeId,
      before: {
        fullName: before.fullName,
        jobTitle: before.jobTitle,
        userId: before.userId,
        scheduleId: before.scheduleId,
        paymentMethod: before.paymentMethod,
        bankName: before.bankName,
        bankAccountNo: before.bankAccountNo,
        hireDate: before.hireDate,
        endDate: before.endDate,
      },
      after: { ...rest, userId, hireDate: dates.hire, endDate: dates.end },
    });
    const bankChanged =
      before.paymentMethod !== rest.paymentMethod ||
      (before.bankName ?? null) !== rest.bankName ||
      (before.bankAccountNo ?? null) !== rest.bankAccountNo;
    if (bankChanged) await tellOwner(tx, ctx, "بيانات القبض اتغيرت", rest.fullName, `/hr/employees/${employeeId}`);
    return { employeeId };
  });
  await linkFingerprintPunches(saved.employeeId);
  return saved;
}

const salaryInPayroll = () =>
  new DomainError("SALARY_IN_PAYROLL", "المرتب ده بيغيّر قسيمة اتعتمدت؛ سوّي الفرق بسطر في الكشف الجاي", 423);

export async function addSalary(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "employee.manage");
  const i = z
    .object({
      employeeId: id,
      baseSalary: zMoneyPositive,
      allowances: zMoney.default("0"),
      effectiveFrom: z.iso.date(),
      note: optText(300),
    })
    .parse(raw);
  return db.$transaction(async (tx) => {
    const emp = await tx.employee.findUnique({
      where: { id: i.employeeId },
      select: { userId: true, fullName: true, hireDate: true, endDate: true },
    });
    if (!emp) throw NotFound("الموظف");
    if (emp.userId === ctx.userId && ctx.role !== "OWNER") throw Forbidden(); // nobody sets their own salary
    const row = await tx.salaryHistory
      .create({
        data: {
          employeeId: i.employeeId,
          baseSalary: i.baseSalary,
          allowances: i.allowances,
          effectiveFrom: asDbDate(i.effectiveFrom),
          note: i.note,
          createdById: ctx.userId,
        },
        select: { id: true },
      })
      .catch((err: unknown) => {
        if (String((err as Error).message).includes("immutable")) throw salaryInPayroll();
        if ((err as { code?: string }).code === "P2002")
          throw Conflict("SALARY_DATE_TAKEN", "فيه مرتب متسجل بنفس التاريخ؛ اختار تاريخ تاني");
        throw err;
      });
    await audit(tx, {
      actorId: ctx.userId,
      action: "salary.change",
      entityType: "SalaryHistory",
      entityId: row.id,
      after: {
        employeeId: i.employeeId,
        baseSalary: i.baseSalary,
        allowances: i.allowances,
        effectiveFrom: i.effectiveFrom,
      },
    });
    await tellOwner(
      tx,
      ctx,
      "مرتب اتغير",
      `${emp.fullName}: ${i.baseSalary} من ${i.effectiveFrom.split("-").reverse().join("/")}`,
      `/hr/employees/${i.employeeId}`,
    );
    // A month already approved without this employee, which the new row would have changed, is settled by hand. Same
    // rule as the trigger guard_salary_history: a later row that governs the whole month leaves it as it was.
    const later = await tx.salaryHistory.findFirst({
      where: { employeeId: i.employeeId, voidedAt: null, effectiveFrom: { gt: asDbDate(i.effectiveFrom) } },
      orderBy: { effectiveFrom: "asc" },
      select: { effectiveFrom: true },
    });
    const employedFrom = dateOnly(emp.hireDate) > i.effectiveFrom ? emp.hireDate : asDbDate(i.effectiveFrom);
    const frozen = await tx.payrollRun.findFirst({
      where: {
        status: { in: ["OWNER_APPROVED", "DISPUTE_WINDOW", "LOCKED", "PAID"] },
        periodTo: { gte: employedFrom },
        periodFrom: {
          ...(later ? { lt: later.effectiveFrom } : {}),
          ...(emp.endDate ? { lte: emp.endDate } : {}),
        },
        payslips: { none: { employeeId: i.employeeId } },
      },
      orderBy: { periodFrom: "asc" },
      select: { periodMonth: true, periodYear: true },
    });
    if (frozen) {
      const accountants = await tx.user.findMany({
        where: { role: "ACCOUNTANT", banned: false },
        select: { id: true },
      });
      await notifyUsers(
        tx,
        accountants.map((a) => a.id).filter((x) => x !== ctx.userId),
        {
          type: "salary.backdated",
          title: "مرتب بتاريخ في شهر اتعتمد",
          body: `${emp.fullName} — ${frozen.periodMonth}/${frozen.periodYear}: سوّيها بسطر في الكشف الجاي`,
          url: `/hr/employees/${i.employeeId}`,
        },
      );
    }
    return { salaryId: row.id };
  });
}

/** A salary row typed by mistake: voided once with a reason and ignored from then on (never deleted or edited). */
export async function voidSalary(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "employee.manage");
  const i = z.object({ salaryId: id, reason: z.string().trim().min(3).max(300) }).parse(raw);
  return db.$transaction(async (tx) => {
    const row = await tx.salaryHistory.findUnique({
      where: { id: i.salaryId },
      include: { employee: { select: { userId: true, fullName: true } } },
    });
    if (!row) throw NotFound("المرتب");
    if (row.employee.userId === ctx.userId && ctx.role !== "OWNER") throw Forbidden();
    const done = await tx.salaryHistory
      .updateMany({
        where: { id: row.id, voidedAt: null },
        data: { voidedAt: new Date(), voidedById: ctx.userId, voidReason: i.reason },
      })
      .catch((err: unknown) => {
        if (String((err as Error).message).includes("immutable")) throw salaryInPayroll();
        throw err;
      });
    if (!done.count) throw Conflict("SALARY_VOIDED", "المرتب ده اتلغى قبل كده");
    await audit(tx, {
      actorId: ctx.userId,
      action: "salary.void",
      entityType: "SalaryHistory",
      entityId: row.id,
      before: {
        employeeId: row.employeeId,
        baseSalary: row.baseSalary,
        allowances: row.allowances,
        effectiveFrom: dateOnly(row.effectiveFrom),
      },
      after: { reason: i.reason },
    });
    await tellOwner(
      tx,
      ctx,
      "مرتب اتلغى",
      `${row.employee.fullName}: ${row.baseSalary.toFixed(2)} من ${dmy(dateOnly(row.effectiveFrom))}`,
      `/hr/employees/${row.employeeId}`,
    );
    return { salaryId: row.id };
  });
}
