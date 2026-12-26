# employees — الموظفين

Spec: `docs/modules/08-payroll.md` (Inputs: Employee, SalaryHistory); defaults `docs/plans/phase-8.md`.

- **Writes** (`service.ts`, `employee.manage`: owner, accountant):
  - `createEmployee`: the code is EMP-#### under an advisory lock; the fingerprint id is unique.
  - `updateEmployee`: profile, schedule, payment method, bank details, end date.
  - `addSalary`: insert-only history from a date. Nobody sets their own salary except the owner. The DB refuses a row that would change a payslip the employee already has in an approved or locked run.
  - Linking, unlinking or moving the link of an OWNER/MANAGER/ACCOUNTANT account is the owner's (`roles.ts`);
    `employeeProfile().account` carries `linkLocked` (field disabled with a reason) and `canClose` (close button).
  - `present.ts`: `stillWorksWhere(date)` / `siteEngineersWhere(date)`, used by the morning jobs and
    `generateRecurring`.
  - The backdated-salary notice follows the same rule as the trigger `guard_salary_history`.
- **Reads** (`repo.ts`, `employee.view`: owner, manager, accountant): `listEmployees` (current salary, account role, schedule), `employeeProfile`.
- **UI**: `/hr/employees`, `/hr/employees/[id]` (`components/employee-forms.tsx`).
- **Corrections:** `voidSalary` (reason; void rows are ignored by every salary reader: filter `voidedAt: null`);
  `updateEmployee` accepts `hireDate`. Both are refused (423) when an approved or locked payslip of the employee would
  change; otherwise a backdated change tells the accountant.
- **Leaving:** `isActive` follows `endDate` at save and by the daily job `employees.deactivate-left`
  (`deactivateLeftEmployees`); pickers and jobs filter on `isActive`. The page offers to close the account.
- The employee page also lists payslips and overtime.
