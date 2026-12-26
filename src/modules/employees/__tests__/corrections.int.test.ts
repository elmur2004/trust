/** Corrections to an employee file: a salary typed by mistake, the hire and end dates, and someone who left. */
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { addDays, todayCairo } from "@/lib/time";
import { buildUser } from "@/test/fixtures/users";
import { DEFAULT_POLICY_RULES } from "@/modules/payroll/policy";
import {
  accountantReview,
  computeRun,
  createRun,
  managerReview,
  ownerApprove,
  savePolicy,
} from "@/modules/payroll/service";
import { employeeOptions, employeeProfile, listEmployees } from "../repo";
import { addSalary, createEmployee, deactivateLeftEmployees, updateEmployee, voidSalary } from "../service";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    const x = toProblem(e);
    const d = x.body.details as { message?: string }[] | undefined;
    return d?.[0]?.message ?? x.body.code;
  }
};

let acc: Ctx;
let mgr: Ctx;
let owner: Ctx;
const make = async (name: string, hireDate: string, userId: string | null = null) =>
  (await createEmployee(owner, { fullName: name, hireDate, paymentMethod: "CASH", userId })).employeeId;
const profile = (employeeId: string, patch: object = {}) =>
  updateEmployee(owner, { employeeId, fullName: "اسم الموظف", paymentMethod: "CASH", ...patch });
const salary = (employeeId: string, baseSalary: string, effectiveFrom: string) =>
  addSalary(acc, { employeeId, baseSalary, effectiveFrom });
const net = async (runId: string, employeeId: string) =>
  (await db.payslip.findUnique({ where: { runId_employeeId: { runId, employeeId } } }))?.net.toFixed(2);
const approve = async (runId: string) => {
  await accountantReview(acc, { runId });
  await managerReview(mgr, { runId });
  await ownerApprove(owner, { runId });
};

beforeAll(async () => {
  acc = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
  mgr = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
  owner = { userId: (await buildUser(db, { role: "OWNER" })).id, role: "OWNER" };
  await savePolicy(owner, { daysPerMonth: 30, rules: DEFAULT_POLICY_RULES });
});

describe("corrections", () => {
  it("a salary typed by mistake is voided with a reason and ignored; refused inside an approved payslip", async () => {
    const id = await make("مرتب غلط", "2024-01-01");
    await salary(id, "5000", "2024-01-01");
    const wrong = await salary(id, "50000", "2025-02-01");
    const { runId } = await createRun(acc, { year: 2025, month: 2 });
    await computeRun(acc, { runId });
    expect(await net(runId, id)).toBe("50000.00");
    expect(await code(voidSalary(mgr, { salaryId: wrong.salaryId, reason: "صفر زيادة" }))).toBe("FORBIDDEN");
    await voidSalary(acc, { salaryId: wrong.salaryId, reason: "صفر زيادة" });
    expect(await code(voidSalary(acc, { salaryId: wrong.salaryId, reason: "تاني" }))).toBe("SALARY_VOIDED");
    expect((await listEmployees(acc)).find((e) => e.id === id)?.base).toBe("5000.00");
    const p = await employeeProfile(acc, id);
    expect(p.salaries.find((s) => s.id === wrong.salaryId)?.voided?.reason).toBe("صفر زيادة");
    await computeRun(acc, { runId });
    expect(await net(runId, id)).toBe("5000.00");
    // the same date can be typed again, correctly
    const right = await salary(id, "5500", "2025-02-01");
    await computeRun(acc, { runId });
    await approve(runId);
    expect(await code(voidSalary(acc, { salaryId: right.salaryId, reason: "متأخر" }))).toBe("SALARY_IN_PAYROLL");
    expect(await code(salary(id, "6000", "2025-02-10"))).toBe("SALARY_IN_PAYROLL");
    // payslips show on the employee file
    expect(p.payslips).toBeDefined();
    expect((await employeeProfile(acc, id)).payslips.map((x) => [x.month, x.net])).toEqual([[2, "5500.00"]]);
  });

  it("the hire and end dates are corrected, but never under an approved payslip", async () => {
    const id = await make("تاريخ غلط", todayCairo());
    await profile(id, { hireDate: "2024-03-01" });
    expect((await employeeProfile(acc, id)).hireDate).toBe("2024-03-01");
    await salary(id, "9000", "2024-03-01");
    expect(await code(profile(id, { endDate: "2024-02-01" }))).toBe("END_BEFORE_HIRE");
    const { runId } = await createRun(acc, { year: 2024, month: 5 });
    await computeRun(acc, { runId });
    await approve(runId);
    expect(await code(profile(id, { hireDate: "2024-05-10" }))).toBe("HIRE_DATE_IN_PAYROLL");
    expect(await code(profile(id, { endDate: "2024-05-10" }))).toBe("END_DATE_IN_PAYROLL");
    expect(await code(profile(id, { endDate: "2024-04-30" }))).toBe("END_DATE_IN_PAYROLL");
    // changes that leave the approved month as it is are fine
    expect(await code(profile(id, { hireDate: "2024-04-01", endDate: "2024-05-31" }))).toBe("OK");
    expect(await code(profile(id, { hireDate: "2024-04-01", endDate: "2024-06-15" }))).toBe("OK");
  });

  it("after the last working day the person leaves pickers and jobs, and the account is offered for closing", async () => {
    const userId = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
    const id = await make("ساب الشغل", "2024-01-01", userId);
    const active = async () => (await db.employee.findUniqueOrThrow({ where: { id } })).isActive;
    const inPicker = async () => (await employeeOptions(acc)).some((e) => e.id === id);
    const yesterday = addDays(todayCairo(), -1);
    await profile(id, { userId, endDate: yesterday });
    expect(await active()).toBe(false);
    expect(await inPicker()).toBe(false);
    expect((await employeeProfile(acc, id)).account).toMatchObject({ offerDeactivate: true });
    await profile(id, { userId, endDate: null });
    expect(await active()).toBe(true);
    // a last day still to come: the daily job switches it off the day after
    await profile(id, { userId, endDate: todayCairo() });
    expect(await active()).toBe(true);
    expect((await deactivateLeftEmployees()).deactivated).toBe(0);
    const tomorrow = new Date(Date.now() + 36 * 3_600_000);
    expect((await deactivateLeftEmployees(tomorrow)).deactivated).toBeGreaterThanOrEqual(1);
    expect(await active()).toBe(false);
    expect((await deactivateLeftEmployees(tomorrow)).deactivated).toBe(0);
    const told = await db.notification.findMany({ where: { userId: owner.userId, type: "employee.left" } });
    expect(told.map((n) => n.url)).toContain(`/hr/employees/${id}`);
  });
});

describe("third review", () => {
  it("the link of an office account's file is changed or cleared by the owner only", async () => {
    const account = async (role: "MANAGER" | "SITE_ENGINEER") => (await buildUser(db, { role })).id;
    const managerUser = await account("MANAGER");
    const spare = await account("SITE_ENGINEER");
    const manager = await make("ملف المدير", "2024-01-01", managerUser);
    const save = (who: Ctx, employeeId: string, userId: string | null) =>
      updateEmployee(who, { employeeId, fullName: "اسم الموظف", paymentMethod: "CASH", userId });
    expect(await code(save(acc, manager, null))).toBe("FORBIDDEN");
    expect(await code(save(acc, manager, spare))).toBe("FORBIDDEN");
    // saving the rest of the file with the link as it is stays allowed
    expect(await code(save(acc, manager, managerUser))).toBe("OK");
    expect((await employeeProfile(acc, manager)).account?.linkLocked).toBe(true);
    expect((await employeeProfile(owner, manager)).account?.linkLocked).toBe(false);
    expect(await code(save(owner, manager, null))).toBe("OK");
    const engineer = await make("ملف مهندس", "2024-01-01", await account("SITE_ENGINEER"));
    expect((await employeeProfile(acc, engineer)).account?.linkLocked).toBe(false);
    expect(await code(save(acc, engineer, null))).toBe("OK");
  });

  it("closing a departed person's account is offered only to whoever may close it", async () => {
    const left = async (role: "ACCOUNTANT" | "SITE_ENGINEER") => {
      const userId = (await buildUser(db, { role })).id;
      const id = await make("ساب", "2024-01-01", userId);
      await profile(id, { userId, endDate: addDays(todayCairo(), -1) });
      return id;
    };
    const accountantFile = await left("ACCOUNTANT");
    const engineerFile = await left("SITE_ENGINEER");
    const canClose = async (who: Ctx, id: string) => (await employeeProfile(who, id)).account?.canClose;
    expect(await canClose(mgr, accountantFile)).toBe(false);
    expect(await canClose(owner, accountantFile)).toBe(true);
    expect(await canClose(mgr, engineerFile)).toBe(true);
    expect(await canClose(acc, engineerFile)).toBe(false);
  });

  it("an old salary row notifies the accountants only when an approved month without the employee would change", async () => {
    const paid = await make("له قسيمة", "2023-01-01");
    await salary(paid, "8000", "2023-06-01");
    const unpaid = await make("من غير قسيمة", "2023-01-01");
    const { runId } = await createRun(acc, { year: 2023, month: 11 });
    await computeRun(acc, { runId });
    await approve(runId);
    const notices = (id: string) =>
      db.notification.count({ where: { type: "salary.backdated", url: `/hr/employees/${id}` } });
    const add = (id: string, from: string) =>
      addSalary(owner, { employeeId: id, baseSalary: "7000", effectiveFrom: from });
    // a later row already governs November: that payslip is as it was
    // (the June row itself may have been told about months approved earlier in this file, before they had one)
    const told = await notices(paid);
    await add(paid, "2023-01-01");
    expect(await notices(paid)).toBe(told);
    await add(unpaid, "2025-03-01"); // after every approved month
    expect(await notices(unpaid)).toBe(0);
    await add(unpaid, "2023-10-01");
    expect(await notices(unpaid)).toBeGreaterThan(0);
    const before = await notices(unpaid);
    // older than the October row, which covers the whole of November
    await add(unpaid, "2023-02-01");
    expect(await notices(unpaid)).toBe(before);
  });
});
