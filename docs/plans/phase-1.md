# Phase 1 — Catalog: plan

> Produced by the `spec-planner` agent on 2026-11-29. The owner asked to proceed autonomously, so each gap uses the recommended default (recorded in `docs/00-requirements.md` §5 "Phase 1 decisions", owner to confirm).

## Gaps and defaults

| #   | Gap                                              | Default                                                                                                                                              |
| --- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1  | Contractor "regions served" has no field         | `ContractorRegion(contractorId, regionId)`; filters the contractor picker, never blocks a rate                                                       |
| G2  | Supplier role in price resolution                | Inside a region tier: the item's supplier → no supplier → any supplier                                                                               |
| G3  | Contractor rate with no region                   | Extra tier after contractor+region: contractor-global                                                                                                |
| G4  | FIXED split                                      | materials = `fixedUnitPrice`, labour = 0; phase 2 forbids "client supplies materials" on FIXED lines                                                 |
| G5  | `ItemComponent.isOptional`                       | Excluded from catalog cost and from the missing flag                                                                                                 |
| G6  | Price history corrections                        | `MaterialPrice` / `LaborRate` insert-only (trigger); same `effectiveFrom` → newest `createdAt` wins                                                  |
| G7  | Region for the catalog cost column               | Region picker (`?region=`), default "global"                                                                                                         |
| G8  | Bulk "+7%"                                       | Signed % (−90…+500) + effective date, optional region/supplier narrowing; one new row per current series; one audit row per batch                    |
| G9  | Import format unknown                            | Three kinds: materials+prices, items+labour, BOM rows; match by code then normalised Arabic name; commit only with 0 errors unless "valid rows only" |
| G10 | Bundles                                          | Data model only; UI in phase 2                                                                                                                       |
| G11 | Arabic search variants (أ/ا، ة/ه، ى/ي)           | `searchKey` column via `normalizeArabic` + pg_trgm GIN index                                                                                         |
| G12 | Archive vs delete                                | Archive only (`isActive=false`); BOM rows may be deleted                                                                                             |
| G13 | BOM qty precision 6 dp; prices per purchase unit | `zBomQty` (6 dp), `zSignedPct`; money helpers `applyPctChange`, `perBaseUnit` (4 dp)                                                                 |
| G14 | Category depth                                   | Max 2 levels (section → subsection), no cycles                                                                                                       |

## Schema delta (`phase1_catalog`)

`ContractorRegion`; `isActive` on `Unit` and `ItemCategory`; `searchKey` on `CatalogItem`, `Material`, `Contractor`, `Supplier`; real FKs `Material.purchaseUnitId`, `MaterialUnitConversion.fromUnitId/toUnitId`; indexes `LaborRate(itemId, contractorId)`, `MaterialPrice(materialId, supplierId)`. Raw SQL: CHECKs (prices ≥ 0, waste 0–100, qtyPerUnit > 0, factor > 0 and from ≠ to, rating 1–5), insert-only triggers on `MaterialPrice` / `LaborRate`, `pg_trgm` + GIN indexes.

## Resolution algorithm

Eligible row: `effectiveFrom ≤ at` and (`effectiveTo` null or ≥ at). Inside a tier: newest `effectiveFrom`, then newest `createdAt`, then highest `id`.

- Material price tiers (S = item supplier, R = region): R+S → R+none → R+any → global+S → global+none → global+any (R null starts at global).
- Labour tiers (C = contractor): C+R → C+global → R → global (no C starts at R). No row → `missing.labor`; a 0 rate is valid.
- FIXED: materials = round4(fixed), labour 0, `missing.fixed` when null. BOM: skip optional; waste = component ?? material default; missing price → listed, adds 0; `materialUnitCost` rounds once at 4 dp.
- `fingerprint` = sha256 of revision, mode, fixed price, components (material, price id, waste, qty) and labour rate id — phase 2 uses it for "prices changed — refresh?".

## Tasks

1. Migration + helpers (`money.ts` additions, `src/lib/arabic.ts`, `todayCairo()`).
2. Pure `catalog/pricing.ts` (pick + compute + fingerprint) with unit tests first.
3. `catalog/resolve.ts`: batched `resolveItemCosts(tx, reqs, { regionId, at })` + `resolveItemCost`.
4. Units, regions, suppliers CRUD. 5. Contractors (+ regions). 6. Materials + prices + conversions. 7. Bulk price update (materials and labour). 8. Categories (depth/cycle guard). 9. Items + BOM (`setItemComponents` replaces the BOM; `revision` bump). 10. Items screen (tree, search, filters, cost column, drawer). 11. Labour matrix + contractor overrides. 12–13. XLSX import (pure parse + dry-run/commit route). 14. Seed, i18n, demo, STATUS, reviews.

## Tests first

| Acceptance                                                                                       | Test                                    | Level |
| ------------------------------------------------------------------------------------------------ | --------------------------------------- | ----- |
| Calculator: waste, region fallback, supplier, contractor override, missing flag, FIXED, rounding | `catalog/__tests__/pricing.test.ts`     | unit  |
| Price change updates every item; history immutable                                               | `catalog/__tests__/catalog.int.test.ts` | int   |
| Bulk +7% → one row per series, one audit row, 403 for non-editors                                | `catalog.int.test.ts`                   | int   |
| Import 500 items < 10 s with row-level errors                                                    | `catalog/__tests__/import.int.test.ts`  | int   |
| Import parsing (Arabic digits, formulas, empty code)                                             | `catalog/__tests__/parse.test.ts`       | unit  |
| Authz (accountant read-only, engineer 403) + UI flow                                             | `e2e/catalog.spec.ts`                   | e2e   |

## Phase 2 contract

`resolveItemCosts` / `resolveItemCost` (with `Tx`) returning `ResolvedItemCost` (costs, components with `materialPriceId`, `laborRateId`, tiers, missing flags, fingerprint); `searchItems(ctx, { q, categoryId?, supplierId?, limit })`; `contractorsFor(ctx, { itemId, regionId })`.

## Demo

See `docs/demos/phase-1.md`.
