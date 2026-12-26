import { deactivateLeftEmployees } from "@/modules/employees/service";
import { lockDueRuns, payrollReminders as remind } from "@/modules/payroll/service";
import type { Handler } from "../registry";

/** payroll.lock-window (every 15 min): runs whose dispute window ended become LOCKED (custody posted once). */
export const payrollLockWindow: Handler<"payroll.lock-window"> = async () => {
  const r = await lockDueRuns();
  if (r.length)
    console.log(
      `[payroll.lock-window] ${r.filter((x) => x.ok).length}/${r.length} locked`,
      r.filter((x) => !x.ok),
    );
};

/** payroll.reminders (09:00): whoever holds a run gets a reminder; the accountant a day before a window closes. */
export const payrollReminders: Handler<"payroll.reminders"> = async () => {
  const n = await remind();
  if (n) console.log(`[payroll.reminders] ${n} reminders`);
};

/** employees.deactivate-left (00:10): people whose last working day has passed leave pickers, jobs and check-in. */
export const employeesDeactivateLeft: Handler<"employees.deactivate-left"> = async () => {
  const r = await deactivateLeftEmployees();
  if (r.deactivated) console.log(`[employees.deactivate-left] ${r.deactivated} employees`);
};
