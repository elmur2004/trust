/**
 * Payroll statuses from which a period's evidence is final — attendance days, exceptions, reports, leave, overtime
 * and salary rows (DB: `payroll_run_frozen()`). Services skip these days instead of hitting the DB guard.
 */
export const PAYROLL_FROZEN = ["OWNER_APPROVED", "DISPUTE_WINDOW", "LOCKED", "PAID"] as const;
export type FrozenStatus = (typeof PAYROLL_FROZEN)[number];
export const isPayrollFrozen = (status: string) => (PAYROLL_FROZEN as readonly string[]).includes(status);
