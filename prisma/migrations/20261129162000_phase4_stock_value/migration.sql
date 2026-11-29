-- AlterTable
ALTER TABLE "StockBalance" ADD COLUMN     "value" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- ═════════════════════════════ phase4_stock_value (20261129162000) ═════════════════════════════
-- Moving-average stock value per (store, material) (ledger-money review B1, 2026-11-29): transfers out and
-- returns to supplier are costed at value × qty / onHand of what is actually in the store, not at the average of
-- everything ever received. Backfill existing rows at their average incoming cost (dev data only).
UPDATE "StockBalance" b SET "value" = LEAST(
    round(b."onHand" * COALESCE(src.cost / NULLIF(src.qty, 0), 0), 2),
    9999999999.99)
FROM (
  SELECT m."storeId", m."materialId",
         SUM(COALESCE(m."totalCost", 0)) AS cost, SUM(m."qtyBase") AS qty
  FROM "StockMovement" m
  WHERE m."status" = 'POSTED' AND m."type" IN ('RECEIPT', 'TRANSFER_IN')
  GROUP BY 1, 2
) src
WHERE src."storeId" = b."storeId" AND src."materialId" = b."materialId" AND b."onHand" > 0;

ALTER TABLE "StockBalance" ADD CONSTRAINT stock_balance_value_range
  CHECK ("value" >= 0 AND ("onHand" <> 0 OR "value" = 0));
