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
import { Conflict, Forbidden, NotFound, Validation } from "@/lib/errors";
import { zMoney, zMoneyPositive } from "@/lib/money";
import { asDbDate } from "@/lib/time";
import { notifyUsers } from "@/modules/notifications/service";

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

const OFFICE = ["OWNER", "MANAGER", "ACCOUNTANT"];

/** A link must point to an existing non-client account; office accounts are linked by the owner only. */
async function checkLink(tx: Tx, ctx: Ctx, userId: string | null | undefined) {
  if (!userId) return;
  const u = await tx.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!u || u.role === "CLIENT")
    throw Validation("الحساب ده مينفعش يتربط بموظف", [{ path: ["userId"], message: "EMPLOYEE_USER_INVALID" }]);
  if (userId === ctx.userId && ctx.role !== "OWNER") throw Forbidden();
  if (OFFICE.includes(u.role) && ctx.role !== "OWNER") throw Forbidden();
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
  return db.$transaction(async (tx) => {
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
}

export async function updateEmployee(ctx: Ctx, raw: unknown) {
  assertCan(ctx, "employee.manage");
  const i = profile.extend({ employeeId: id, endDate: z.iso.date().optional().nullable() }).parse(raw);
  return db.$transaction(async (tx) => {
    const before = await tx.employee.findUnique({ where: { id: i.employeeId } });
    if (!before) throw NotFound("الموظف");
    // nobody edits their own file (schedule, fingerprint id, bank, end date) except the owner
    if (before.userId === ctx.userId && ctx.role !== "OWNER") throw Forbidden();
    const { employeeId, endDate, ...rest } = i;
    const userId = rest.userId === undefined ? before.userId : (rest.userId ?? null);
    if (userId !== before.userId) await checkLink(tx, ctx, userId);
    await tx.employee
      .update({
        where: { id: employeeId },
        data: {
          ...rest,
          userId,
          scheduleId: rest.scheduleId ?? null,
          endDate: endDate ? asDbDate(endDate) : null,
        },
      })
      .catch(unique);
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
        endDate: before.endDate,
      },
      after: { ...rest, userId },
    });
    const bankChanged =
      before.paymentMethod !== rest.paymentMethod ||
      (before.bankName ?? null) !== rest.bankName ||
      (before.bankAccountNo ?? null) !== rest.bankAccountNo;
    if (bankChanged) await tellOwner(tx, ctx, "بيانات القبض اتغيرت", rest.fullName, `/hr/employees/${employeeId}`);
    return { employeeId };
  });
}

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
    const emp = await tx.employee.findUnique({ where: { id: i.employeeId }, select: { userId: true, fullName: true } });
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
    // a salary dated inside a month already approved (the employee had no payslip there) is settled by hand
    const frozen = await tx.payrollRun.findFirst({
      where: {
        status: { in: ["OWNER_APPROVED", "DISPUTE_WINDOW", "LOCKED", "PAID"] },
        periodTo: { gte: asDbDate(i.effectiveFrom) },
      },
      select: { id: true, periodMonth: true, periodYear: true },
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
