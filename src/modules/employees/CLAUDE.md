# employees — الموظفين

Spec: `docs/modules/08-payroll.md` (Inputs: Employee, SalaryHistory); defaults `docs/plans/phase-8.md`.

- **Writes** (`service.ts`, `employee.manage`: owner, accountant):
  - `createEmployee`: the code is EMP-#### under an advisory lock; the fingerprint id is unique.
  - `updateEmployee`: profile, schedule, payment method, bank details, end date.
  - `addSalary`: insert-only history from a date. Nobody sets their own salary except the owner. The DB refuses a row that would change a payslip the employee already has in an approved or locked run.
- **Reads** (`repo.ts`, `employee.view`: owner, manager, accountant): `listEmployees` (current salary, account role, schedule), `employeeProfile`.
- **UI**: `/hr/employees`, `/hr/employees/[id]` (`components/employee-forms.tsx`).
