-- Phase 8 follow-up: a salary row is refused only when it would change a payslip the employee already has in an
-- approved/locked run (a new hire's history can still be entered from their hire date).
CREATE OR REPLACE FUNCTION guard_salary_history() RETURNS trigger AS $$
DECLARE
  r RECORD;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'immutable: salary row % is history; add a new row instead', OLD."id";
  END IF;
  FOR r IN SELECT p."id", p."status"::text AS status
           FROM "PayrollRun" p JOIN "Payslip" s ON s."runId" = p."id" AND s."employeeId" = NEW."employeeId"
           WHERE p."periodTo" >= NEW."effectiveFrom"
           FOR SHARE OF p LOOP
    IF payroll_run_frozen(r.status) THEN
      RAISE EXCEPTION 'immutable: a salary effective % changes payroll run % (%), approved or locked',
        NEW."effectiveFrom", r."id", r.status;
    END IF;
  END LOOP;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
