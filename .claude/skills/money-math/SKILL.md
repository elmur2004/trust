---
name: money-math
description: How to compute money and quantities (Decimal, rounding rule, estimate totals, supervision %, BOM roll-up, formatting EGP). Use whenever code adds, multiplies, rounds, compares or displays money or quantities.
---

Use `src/lib/money.ts` only. It wraps `decimal.js` (configured precision 34, ROUND_HALF_UP).

API (keep it this small):
- `D(x)` → Decimal from string | Decimal | Prisma.Decimal. `number` is rejected by the type (`DecimalLike`) on purpose.
- `round2(d)`, `round3(d)`, `round4(d)`.
- `lineTotal(qty, unitPrice)` = round2(qty × unitPrice).
- `materialUnitCost(components)` = Σ qtyPerUnit × (1 + wastePct/100) × unitPrice (4 dp).
- `estimateTotals(lines, supervisionPct, discount, taxPct)` → { subtotalMaterials, subtotalLabor, directCost, supervisionAmount, discount, taxAmount, grandTotal }.
  Rule: each line total rounded to 2 dp → sum → supervision = round2(directCost × pct/100) → minus discount → tax on (direct + supervision − discount) → grand total.
- `bomRollup(lines)` → Map<materialId, totalQtyBase> = Σ line.qty × qtyPerUnit × (1 + waste/100), rounded to 3 dp at the end.
- `formatEGP(d)` → "125,000.00 ج.م" (Latin digits, `ar-EG-u-nu-latn`; negatives get a U+200E prefix; exact string formatting, no Number). `formatQty(d)` → up to 3 dp. `isNegativeMoney(d)` → negative after 2 dp rounding (drives the danger colour in `MoneyText`).
- zod helpers accept strings only ("1250.50", Arabic digits "١٢٥٠٫٥" and thousands separators are normalised): `zMoney` (≥ 0, Decimal(14,2)), `zSignedMoney`, `zRate` (Decimal(14,4)), `zQty` (≥ 0, Decimal(14,3)), `zPct` (0–100). Oversized input is a 422, never a DB overflow.
- Still to add in the phases that need them (never round outside this file): base-unit conversion (3 dp), day rate (base / daysPerMonth), payslip line amount, invoice totals, milestone % of amount, custody balance, allocation open amount.

Rules: compare with `.eq/.gt/.lt`, never `===` on Decimals; serialize to string in DTOs; parse back in services. Property-test any new calculator with fast-check (sum of rounded lines equals total; scaling invariants).

## Lock order (the DB guards lock parents; services must take locks in the same order or they deadlock)
- **Payments before invoices** (the PaymentAllocation trigger locks the payment, then the invoice). A service that must lock both: payment rows first, then invoice rows, each set sorted by id.
- **Parent before children**: lock the EstimateVersion / Invoice / PayrollRun row (`SELECT … FOR UPDATE`) before writing its lines; the guards take `FOR NO KEY UPDATE` on the parent, so writers of one parent are serialised.
- **Stock**: lock `StockBalance` rows sorted by (storeId, materialId); for a transfer, lock the TRANSFER_OUT before its TRANSFER_IN.
- **Sequences last**: call `nextNumber` as the last write in the transaction — its row lock is held until commit.
- Render PDFs outside the transaction (`pdfAssetId` writes also take the parent lock).
