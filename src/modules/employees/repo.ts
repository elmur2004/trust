/** Employee reads (employee.view: owner, manager, accountant). */
import "server-only";
import { assertCan, can, canManageAccount, type Ctx, type Role } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { NotFound } from "@/lib/errors";
import { dateOnly, todayCairo } from "@/lib/time";
import { isOfficeRole } from "./roles";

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
        where: { effectiveFrom: { lte: today }, voidedAt: null },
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
      user: { select: { role: true, username: true, banned: true } },
      salaryHistory: {
        orderBy: { effectiveFrom: "desc" },
        select: {
          id: true,
          baseSalary: true,
          allowances: true,
          effectiveFrom: true,
          note: true,
          voidedAt: true,
          voidReason: true,
        },
      },
      custodyAccount: { select: { balance: true } },
      payslips: {
        orderBy: [{ run: { periodYear: "desc" } }, { run: { periodMonth: "desc" } }],
        take: 12,
        select: {
          id: true,
          net: true,
          runId: true,
          run: { select: { periodYear: true, periodMonth: true, status: true } },
        },
      },
      overtimeRequests: {
        orderBy: [{ workDate: "desc" }, { createdAt: "desc" }],
        take: 10,
        select: { id: true, workDate: true, minutes: true, status: true, reason: true },
      },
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
    account: e.user
      ? {
          userId: e.userId!,
          role: e.user.role,
          username: e.user.username,
          banned: !!e.user.banned,
          /** Only the owner changes or clears the link of an office account. */
          linkLocked: isOfficeRole(e.user.role) && ctx.role !== "OWNER",
          /** Whoever may switch this account off (the users service decides the same way); never one's own. */
          canClose:
            can(ctx, "user.manageStaff") && canManageAccount(ctx.role, e.user.role as Role) && e.userId !== ctx.userId,
          /** Left (last working day passed) with a sign-in that still works. */
          offerDeactivate: !e.user.banned && !!e.endDate && dateOnly(e.endDate) < todayCairo(),
        }
      : null,
    salaries: e.salaryHistory.map((s) => ({
      id: s.id,
      base: s.baseSalary.toFixed(2),
      allowances: s.allowances.toFixed(2),
      from: dateOnly(s.effectiveFrom),
      note: s.note,
      voided: s.voidedAt ? { at: s.voidedAt.toISOString(), reason: s.voidReason ?? "" } : null,
    })),
    payslips: e.payslips.map((x) => ({
      id: x.id,
      runId: x.runId,
      year: x.run.periodYear,
      month: x.run.periodMonth,
      status: x.run.status,
      net: x.net.toFixed(2),
    })),
    overtime: e.overtimeRequests.map((o) => ({
      id: o.id,
      workDate: dateOnly(o.workDate),
      minutes: o.minutes,
      status: o.status,
      reason: o.reason,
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
      // the current link stays listed even when that account was closed, so the field still shows it
      OR: [{ employee: null, banned: false }, ...(currentUserId ? [{ id: currentUserId }] : [])],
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
