/** Employee reads (employee.view: owner, manager, accountant). */
import "server-only";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { NotFound } from "@/lib/errors";
import { dateOnly, todayCairo } from "@/lib/time";

export async function listEmployees(ctx: Ctx) {
  assertCan(ctx, "employee.view");
  const today = new Date(`${todayCairo()}T00:00:00.000Z`);
  const rows = await db.employee.findMany({
    orderBy: [{ isActive: "desc" }, { fullName: "asc" }],
    select: {
      id: true,
      code: true,
      fullName: true,
      jobTitle: true,
      isActive: true,
      endDate: true,
      paymentMethod: true,
      user: { select: { role: true } },
      schedule: { select: { name: true } },
      salaryHistory: {
        where: { effectiveFrom: { lte: today } },
        orderBy: { effectiveFrom: "desc" },
        take: 1,
        select: { baseSalary: true, allowances: true },
      },
    },
  });
  return rows.map((e) => ({
    id: e.id,
    code: e.code,
    name: e.fullName,
    jobTitle: e.jobTitle,
    active: e.isActive && (!e.endDate || dateOnly(e.endDate) >= todayCairo()),
    role: e.user?.role ?? null,
    schedule: e.schedule?.name ?? null,
    paymentMethod: e.paymentMethod,
    base: e.salaryHistory[0]?.baseSalary.toFixed(2) ?? null,
    allowances: e.salaryHistory[0]?.allowances.toFixed(2) ?? null,
  }));
}

export async function employeeProfile(ctx: Ctx, employeeId: string) {
  assertCan(ctx, "employee.view");
  const e = await db.employee.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      code: true,
      fullName: true,
      jobTitle: true,
      phone: true,
      hireDate: true,
      endDate: true,
      scheduleId: true,
      paymentMethod: true,
      bankName: true,
      bankAccountNo: true,
      fingerprintId: true,
      userId: true,
      user: { select: { role: true, username: true } },
      salaryHistory: {
        orderBy: { effectiveFrom: "desc" },
        select: { id: true, baseSalary: true, allowances: true, effectiveFrom: true, note: true },
      },
      custodyAccount: { select: { balance: true } },
    },
  });
  if (!e) throw NotFound("الموظف");
  const schedules = await db.workSchedule.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  return {
    id: e.id,
    code: e.code,
    own: e.userId === ctx.userId,
    form: {
      fullName: e.fullName,
      jobTitle: e.jobTitle ?? "",
      phone: e.phone ?? "",
      scheduleId: e.scheduleId ?? "",
      paymentMethod: e.paymentMethod,
      bankName: e.bankName ?? "",
      bankAccountNo: e.bankAccountNo ?? "",
      fingerprintId: e.fingerprintId ?? "",
      endDate: e.endDate ? dateOnly(e.endDate) : "",
      userId: e.userId ?? "",
    },
    hireDate: dateOnly(e.hireDate),
    account: e.user ? { role: e.user.role, username: e.user.username } : null,
    salaries: e.salaryHistory.map((s) => ({
      id: s.id,
      base: s.baseSalary.toFixed(2),
      allowances: s.allowances.toFixed(2),
      from: dateOnly(s.effectiveFrom),
      note: s.note,
    })),
    custody: e.custodyAccount?.balance.toFixed(2) ?? null,
    schedules,
  };
}
export type EmployeeProfileDTO = Awaited<ReturnType<typeof employeeProfile>>;

/** Staff accounts that can be linked to an employee file (no client accounts, none already linked elsewhere). */
export async function linkableUsers(ctx: Ctx, currentUserId: string | null = null) {
  assertCan(ctx, "employee.view");
  const rows = await db.user.findMany({
    where: {
      role: { not: "CLIENT" },
      banned: false,
      OR: [{ employee: null }, ...(currentUserId ? [{ id: currentUserId }] : [])],
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true, username: true, role: true },
  });
  return rows.map((u) => ({ id: u.id, name: u.name, username: u.username ?? "", role: u.role as string }));
}

/** Active employees for pickers (overtime, …). */
export async function employeeOptions(ctx: Ctx) {
  assertCan(ctx, "employee.view");
  const rows = await db.employee.findMany({
    where: { isActive: true },
    orderBy: { fullName: "asc" },
    select: { id: true, fullName: true },
  });
  return rows.map((e) => ({ id: e.id, name: e.fullName }));
}
