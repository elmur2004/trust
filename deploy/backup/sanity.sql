-- Restore sanity checks (phase 9): run against a restored copy (weekly verify, restore drill, full restore). Each
-- query returns the number of violations; the run fails unless every row says 0. pg_restore loads the data before it
-- creates the triggers, so what a trigger enforces is re-checked here from the ledgers themselves (CHECK constraints
-- are part of the table definitions and are enforced during the load). Trigger presence is compared by name with
-- the dump's manifest (backup.sh / verify.sh / restore-drill.sh).
\set ON_ERROR_STOP on

-- every migration that was not rolled back finished (a failed attempt that was rolled back and re-applied is fine)
SELECT 'migrations_applied' AS check, CASE WHEN count(*) > 0 AND bool_and(finished_at IS NOT NULL) THEN 0 ELSE 1 END AS violations
FROM "_prisma_migrations" WHERE rolled_back_at IS NULL
UNION ALL
-- the two guards added last must exist (the manifest comparison covers every other trigger by name)
SELECT 'guard_triggers_present', 2 - count(*)::int FROM pg_trigger t
WHERE NOT t.tgisinternal AND t.tgname IN ('audit_log_append_only', 'holiday_payroll_lock')
UNION ALL
-- stock: every balance equals the signed sum of its posted movements (a reversal undoes its original) and is never
-- negative (src/modules/inventory/ledger.ts)
SELECT 'stock_balance_equals_ledger', count(*) FROM "StockBalance" b
LEFT JOIN (
  SELECT m."storeId", m."materialId",
    sum(CASE
      WHEN m."type" IN ('RECEIPT', 'RETURN_FROM_WORKER', 'TRANSFER_IN', 'ADJUST_IN') THEN m."qtyBase"
      WHEN m."type" IN ('ISSUE', 'RETURN_TO_SUPPLIER', 'TRANSFER_OUT', 'WRITE_OFF', 'ADJUST_OUT') THEN -m."qtyBase"
      WHEN o."type" IN ('RECEIPT', 'RETURN_FROM_WORKER', 'TRANSFER_IN', 'ADJUST_IN') THEN -m."qtyBase"
      ELSE m."qtyBase" END) AS q
  FROM "StockMovement" m LEFT JOIN "StockMovement" o ON o."id" = m."reversesMovementId"
  WHERE m."status" = 'POSTED' GROUP BY 1, 2
) s ON s."storeId" = b."storeId" AND s."materialId" = b."materialId"
WHERE b."onHand" <> COALESCE(s.q, 0) OR b."onHand" < 0
UNION ALL
-- client finance: an invoice's paid amount equals its live allocations
SELECT 'invoice_paid_equals_allocations', count(*) FROM (
  SELECT i."id" FROM "Invoice" i
  LEFT JOIN (
    SELECT a."invoiceId", sum(a."amount") AS s FROM "PaymentAllocation" a
    JOIN "ClientPayment" p ON p."id" = a."paymentId" AND p."voidedAt" IS NULL GROUP BY 1
  ) a ON a."invoiceId" = i."id"
  WHERE i."paidAmount" <> COALESCE(a.s, 0)
) x
UNION ALL
-- client finance: a payment never allocates more than its amount
SELECT 'allocations_within_payment', count(*) FROM (
  SELECT p."id" FROM "ClientPayment" p JOIN "PaymentAllocation" a ON a."paymentId" = p."id"
  GROUP BY p."id", p."amount" HAVING sum(a."amount") > p."amount"
) x
UNION ALL
-- project costs: a cancelling entry is exactly minus its original, on the same project and source
SELECT 'cost_reversal_mirrors_original', count(*) FROM "ProjectCostEntry" r
JOIN "ProjectCostEntry" o ON o."id" = r."reversesEntryId"
WHERE r."amount" <> -o."amount" OR r."projectId" <> o."projectId" OR r."source" <> o."source" OR r."sourceId" <> o."sourceId"
UNION ALL
-- project costs: a contractor payment's LABOR cost nets to its amount, or to 0 once voided
SELECT 'labor_cost_matches_payment', count(*) FROM "ContractorPayment" p
LEFT JOIN (
  SELECT c."sourceId", sum(c."amount") AS s, count(*) FILTER (WHERE c."reversesEntryId" IS NULL) AS originals
  FROM "ProjectCostEntry" c WHERE c."source" = 'LABOR' GROUP BY 1
) c ON c."sourceId" = p."id"
WHERE COALESCE(c.s, 0) <> (CASE WHEN p."voidedAt" IS NULL THEN p."amount" ELSE 0 END) OR COALESCE(c.originals, 0) <> 1
UNION ALL
-- custody: the account balance equals its approved ledger
SELECT 'custody_balance_equals_ledger', count(*) FROM (
  SELECT c."id" FROM "CustodyAccount" c
  LEFT JOIN (
    SELECT t."accountId",
      sum((CASE t."type" WHEN 'ADVANCE' THEN 1 WHEN 'SPEND' THEN -1 WHEN 'RETURN' THEN -1 ELSE 0 END)
          * t."amount" * (CASE WHEN t."reversesTxId" IS NULL THEN 1 ELSE -1 END)) AS s
    FROM "CustodyTransaction" t WHERE t."status" = 'APPROVED' GROUP BY 1
  ) l ON l."accountId" = c."id"
  WHERE c."balance" <> COALESCE(l.s, 0)
) x
UNION ALL
-- payroll: a payslip's earnings, deductions and net equal its lines (a payslip without lines has nothing)
SELECT 'payslip_totals_equal_lines', count(*) FROM "Payslip" p
LEFT JOIN (
  SELECT l."payslipId",
    sum(l."amount") FILTER (WHERE l."kind" = 'EARNING') AS e,
    sum(l."amount") FILTER (WHERE l."kind" <> 'EARNING') AS d
  FROM "PayslipLine" l GROUP BY 1
) l ON l."payslipId" = p."id"
WHERE p."earnings" <> COALESCE(l.e, 0) OR p."deductions" <> COALESCE(l.d, 0)
   OR p."net" <> COALESCE(l.e, 0) - COALESCE(l.d, 0)
UNION ALL
-- payroll: a run's totals equal its payslips
SELECT 'payroll_run_totals_equal_payslips', count(*) FROM "PayrollRun" r
LEFT JOIN (
  SELECT "runId", sum("net") AS n, sum("earnings") AS e, sum("deductions") AS d FROM "Payslip" GROUP BY 1
) p ON p."runId" = r."id"
WHERE r."totalNet" <> COALESCE(p.n, 0) OR r."totalEarnings" <> COALESCE(p.e, 0)
   OR r."totalDeductions" <> COALESCE(p.d, 0);
